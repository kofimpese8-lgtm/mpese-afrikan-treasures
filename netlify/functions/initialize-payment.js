
exports.handler = async (event) => {
  if (event.httpMethod !== "POST") {
    return {
      statusCode: 405,
      body: JSON.stringify({ error: "Method not allowed" })
    };
  }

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
    const supabaseUrl = process.env.SUPABASE_URL;
    const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

    if (!secret || !supabaseUrl || !supabaseKey) {
      throw new Error("Payment or database configuration missing");
    }

    const amount = Math.round(total * 100);

    const paymentResponse = await fetch(
      "https://api.paystack.co/transaction/initialize",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${secret}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          email,
          amount,
          currency: "GHS",
          callback_url: "https://mpeseafrikantreasures.netlify.app/",
          metadata: {
            cart: cart.map(item => ({
              id: item.id,
              qty: item.qty
            }))
          }
        })
      }
    );

    const paymentResult = await paymentResponse.json();

    if (!paymentResponse.ok || !paymentResult.status) {
      return {
        statusCode: 400,
        body: JSON.stringify({
          error: paymentResult.message || "Payment initialization failed"
        })
      };
    }

    const reference = paymentResult.data.reference;

    // Save the pending order in Supabase
    const orderResponse = await fetch(
      `${supabaseUrl.replace(/\/$/, "")}/rest/v1/orders`,
      {
        method: "POST",
        headers: {
          apikey: supabaseKey,
          Authorization: `Bearer ${supabaseKey}`,
          "Content-Type": "application/json",
          Prefer: "return=minimal"
        },
        body: JSON.stringify({
          reference,
          customer_email: email,
          amount,
          currency: "GHS",
          status: "pending",
          items: cart.map(item => ({
            id: item.id,
            qty: item.qty
          }))
        })
      }
    );

    if (!orderResponse.ok) {
      throw new Error("Could not save pending order");
    }

    return {
      statusCode: 200,
      body: JSON.stringify({
        authorization_url: paymentResult.data.authorization_url,
        reference
      })
    };

  } catch (error) {
    return {
      statusCode: 500,
      body: JSON.stringify({
        error: "Unable to initialize payment or save order"
      })
    };
  }
};
