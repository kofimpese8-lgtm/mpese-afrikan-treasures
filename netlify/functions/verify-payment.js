
exports.handler = async (event) => {
  if (event.httpMethod !== "POST") {
    return {
      statusCode: 405,
      body: JSON.stringify({ error: "Method not allowed" })
    };
  }

  try {
    const { reference } = JSON.parse(event.body || "{}");

    if (
      typeof reference !== "string" ||
      !/^[a-zA-Z0-9._=-]{1,100}$/.test(reference)
    ) {
      return {
        statusCode: 400,
        body: JSON.stringify({ error: "Invalid reference" })
      };
    }

    const secret = process.env.PAYSTACK_SECRET_KEY;
    const supabaseUrl = process.env.SUPABASE_URL;
    const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

    if (!secret || !supabaseUrl || !supabaseKey) {
      throw new Error("Configuration missing");
    }

    const baseUrl = supabaseUrl.replace(/\/$/, "");

    // Find the original pending order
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

    // Verify directly with Paystack
    const paymentResponse = await fetch(
      `https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`,
      {
        headers: {
          Authorization: `Bearer ${secret}`
        }
      }
    );

    const paymentResult = await paymentResponse.json();

    if (!paymentResponse.ok || !paymentResult.status) {
      throw new Error("Paystack verification failed");
    }

    const payment = paymentResult.data;

    const verified =
      payment.status === "success" &&
      payment.reference === order.reference &&
      payment.amount === order.amount &&
      payment.currency === order.currency &&
      payment.customer?.email?.toLowerCase() ===
        order.customer_email.toLowerCase();

    if (!verified) {
      return {
        statusCode: 400,
        body: JSON.stringify({ verified: false })
      };
    }

    // Update the order only after successful verification
    if (order.status !== "paid") {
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

      const updatedOrders = await updateResponse.json();

      if (!updatedOrders.length) {
        return {
          statusCode: 409,
          body: JSON.stringify({
            verified: false,
            error: "Order status could not be updated"
          })
        };
      }
    }

    return {
      statusCode: 200,
      body: JSON.stringify({
        verified: true,
        reference,
        status: "paid"
      })
    };

  } catch (error) {
    return {
      statusCode: 500,
      body: JSON.stringify({
        error: "Unable to verify payment"
      })
    };
  }
};
