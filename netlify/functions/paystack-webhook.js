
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

    if (!secret) {
      throw new Error("Payment secret missing");
    }

    const signature = event.headers["x-paystack-signature"];

    if (!signature || !event.body) {
      return {
        statusCode: 400,
        body: JSON.stringify({ error: "Invalid webhook request" })
      };
    }

    const hash = crypto
      .createHmac("sha512", secret)
      .update(event.body)
      .digest("hex");

    const valid =
      Buffer.from(hash, "hex").length ===
        Buffer.from(signature, "hex").length &&
      crypto.timingSafeEqual(
        Buffer.from(hash, "hex"),
        Buffer.from(signature, "hex")
      );

    if (!valid) {
      return {
        statusCode: 401,
        body: JSON.stringify({ error: "Invalid signature" })
      };
    }

    const payload = JSON.parse(event.body);

    if (payload.event !== "charge.success") {
      return {
        statusCode: 200,
        body: JSON.stringify({ received: true })
      };
    }

    const payment = payload.data;

    if (
      payment.status !== "success" ||
      payment.currency !== "GHS" ||
      !payment.reference
    ) {
      return {
        statusCode: 400,
        body: JSON.stringify({ error: "Invalid payment details" })
      };
    }

    // Payment signature is valid.
    // Persistent order recording will be connected next.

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

