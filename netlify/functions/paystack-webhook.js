
const crypto = require("crypto");

exports.handler = async (event) => {
  if (event.httpMethod !== "POST") {
    return {
      statusCode: 405,
      body: JSON.stringify({ error: "Method not allowed" })
    };
  }

  try {
    const secret = process.env.PAYSTACK_SECRET_KEY;
    const supabaseUrl = process.env.SUPABASE_URL;
    const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

    if (!secret || !supabaseUrl || !supabaseKey) {
      throw new Error("Configuration missing");
    }

    const body = event.isBase64Encoded
      ? Buffer.from(event.body || "", "base64").toString("utf8")
      : event.body || "";

    const signature =
      event.headers["x-paystack-signature"] ||
      event.headers["X-Paystack-Signature"];

    if (!signature || !/^[a-f0-9]{128}$/i.test(signature)) {
      return {
        statusCode: 401,
        body: JSON.stringify({ error: "Invalid signature" })
      };
    }

    const expected = crypto
      .createHmac("sha512", secret)
      .update(body)
      .digest("hex");

    const signatureBuffer = Buffer.from(signature, "hex");
    const expectedBuffer = Buffer.from(expected, "hex");

    if (!crypto.timingSafeEqual(signatureBuffer, expectedBuffer)) {
      return {
        statusCode: 401,
        body: JSON.stringify({ error: "Invalid signature" })
      };
    }

    const payload = JSON.parse(body);

    if (payload.event !== "charge.success") {
      return {
        statusCode: 200,
        body: JSON.stringify({ received: true })
      };
    }

    const payment = payload.data;

    if (
      !payment ||
      payment.status !== "success" ||
      !payment.reference ||
      payment.currency !== "GHS"
    ) {
      return {
        statusCode: 400,
        body: JSON.stringify({ error: "Invalid payment details" })
      };
    }

    const baseUrl = supabaseUrl.replace(/\/$/, "");
    const reference = payment.reference;

    // Find the original order
    const orderResponse = await fetch(
      `${baseUrl}/rest/v1/orders?reference=eq.${encodeURIComponent(reference)}&select=*`,
      {
        headers: {
          apikey: supabaseKey,
          Authorization: `Bearer ${supabaseKey}`
        }
      }
    );

    if (!orderResponse.ok) {
      throw new Error("Could not retrieve order");
    }

    const orders = await orderResponse.json();
    const order = orders[0];

    if (!order) {
      return {
        statusCode: 404,
        body: JSON.stringify({ error: "Order not found" })
      };
    }

    // Match the payment against the saved order
    const verified =
      payment.reference === order.reference &&
      payment.amount === order.amount &&
      payment.currency === order.currency &&
      payment.customer?.email?.toLowerCase() ===
        order.customer_email.toLowerCase();

    if (!verified) {
      return {
        statusCode: 400,
        body: JSON.stringify({ error: "Payment does not match order" })
      };
    }

    // Avoid processing an already-paid order again
    if (order.status === "paid") {
      return {
        statusCode: 200,
        body: JSON.stringify({ received: true, already_paid: true })
      };
    }

    if (order.status !== "pending") {
      return {
        statusCode: 409,
        body: JSON.stringify({ error: "Order is not pending" })
      };
    }

    const updateResponse = await fetch(
      `${baseUrl}/rest/v1/orders?reference=eq.${encodeURIComponent(reference)}&status=eq.pending`,
      {
        method: "PATCH",
        headers: {
          apikey: supabaseKey,
          Authorization: `Bearer ${supabaseKey}`,
          "Content-Type": "application/json",
          Prefer: "return=representation"
        },
        body: JSON.stringify({
          status: "paid",
          paid_at: new Date().toISOString()
        })
      }
    );

    if (!updateResponse.ok) {
      throw new Error("Could not update order");
    }

    const updated = await updateResponse.json();

    if (!updated.length) {
      return {
        statusCode: 409,
        body: JSON.stringify({ error: "Order update conflict" })
      };
    }

    return {
      statusCode: 200,
      body: JSON.stringify({
        received: true,
        payment_verified: true
      })
    };

  } catch (error) {
    return {
      statusCode: 500,
      body: JSON.stringify({ error: "Webhook processing failed" })
    };
  }
};
