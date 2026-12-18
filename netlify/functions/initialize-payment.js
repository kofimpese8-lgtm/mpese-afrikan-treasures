
exports.handler = async (event) => {
  if (event.httpMethod !== "POST") {
    return {
      statusCode: 405,
      body: JSON.stringify({
  email,
  amount: Math.round(total * 100),
  currency: "GHS",
  callback_url: "https://mpeseafrikantreasures.netlify.app/",
  metadata: {
    cart: cart.map(item => ({
      id: item.id,
      qty: item.qty
    }))
  }
})

  try {
    const { email, cart } = JSON.parse(event.body || "{}");

    if (
      typeof email !== "string" ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
      !Array.isArray(cart) ||
      cart.length === 0 ||
      cart.length > 50
    ) {
      return {
        statusCode: 400,
        body: JSON.stringify({ error: "Invalid order details" })
      };
    }

    // Trusted server-side catalogue pricing
    const categories = {
      Jewellery: { count: 50, prefix: "JEW", base: 80 },
      Kente: { count: 50, prefix: "KEN", base: 250 },
      Artefacts: { count: 70, prefix: "ART", base: 100 },
      Clothing: { count: 50, prefix: "CLO", base: 120 },
      Heritage: { count: 50, prefix: "HER", base: 100 }
    };

    const products = {};

    for (const category of Object.values(categories)) {
      for (let i = 0; i < category.count; i++) {
        const id = `${category.prefix}-${String(i + 1).padStart(3, "0")}`;

        products[id] = category.base + ((i * 37) % 450);
      }
    }

    let total = 0;

    for (const item of cart) {
      if (
        !item ||
        typeof item.id !== "string" ||
        !Number.isInteger(item.qty) ||
        item.qty < 1 ||
        item.qty > 10 ||
        !Object.prototype.hasOwnProperty.call(products, item.id)
      ) {
        return {
          statusCode: 400,
          body: JSON.stringify({ error: "Invalid cart item" })
        };
      }

      total += products[item.id] * item.qty;
    }

    const secret = process.env.PAYSTACK_SECRET_KEY;

    if (!secret) {
      throw new Error("Paystack key missing");
    }

    const response = await fetch(
      "https://api.paystack.co/transaction/initialize",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${secret}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          email,
          amount: Math.round(total * 100),
          currency: "GHS"
        })
      }
    );

    const result = await response.json();

    if (!response.ok || !result.status) {
      return {
        statusCode: 400,
        body: JSON.stringify({
          error: result.message || "Payment initialization failed"
        })
      };
    }

    return {
      statusCode: 200,
      body: JSON.stringify({
        authorization_url: result.data.authorization_url,
        reference: result.data.reference
      })
    };

  } catch (error) {
    return {
      statusCode: 500,
      body: JSON.stringify({
        error: "Unable to initialize payment"
      })
    };
  }
};
