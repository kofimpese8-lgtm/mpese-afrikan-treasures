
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

    if (!secret) {
      throw new Error("Payment key missing");
    }

    const response = await fetch(
      `https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`,
      {
        headers: {
          Authorization: `Bearer ${secret}`
        }
      }
    );

    const result = await response.json();

    if (!response.ok || !result.status) {
      return {
        statusCode: 400,
        body: JSON.stringify({ error: "Verification failed" })
      };
    }

    const payment = result.data;
    const categories = {
      JEW: { count: 50, base: 80 },
      KEN: { count: 50, base: 250 },
      ART: { count: 70, base: 100 },
      CLO: { count: 50, base: 120 },
      HER: { count: 50, base: 100 }
    };

    const cart = payment.metadata?.cart;

    if (!Array.isArray(cart) || cart.length === 0) {
      return {
        statusCode: 400,
        body: JSON.stringify({ error: "Order details missing" })
      };
    }

    let expectedTotal = 0;

    for (const item of cart) {
      const match = /^([A-Z]{3})-(\d{3})$/.exec(item.id || "");
      const category = match && categories[match[1]];
      const number = match ? Number(match[2]) : 0;

      if (
        !category ||
        number < 1 ||
        number > category.count ||
        !Number.isInteger(item.qty) ||
        item.qty < 1 ||
        item.qty > 10
      ) {
        return {
          statusCode: 400,
          body: JSON.stringify({ error: "Invalid order details" })
        };
      }

      expectedTotal +=
        (category.base + (((number - 1) * 37) % 450)) * item.qty;
    }

    const verified =
      payment.status === "success" &&
      payment.reference === reference &&
      payment.currency === "GHS" &&
      payment.amount === Math.round(expectedTotal * 100);

    return {
      statusCode: 200,
      body: JSON.stringify({
        verified,
        status: payment.status,
        reference: payment.reference,
        amount: payment.amount,
        currency: payment.currency
      })
    };

  } catch (error) {
    return {
      statusCode: 500,
      body: JSON.stringify({ error: "Unable to verify payment" })
    };
  }
};
