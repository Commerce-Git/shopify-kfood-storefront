/* eslint-disable @typescript-eslint/no-require-imports */
const { user, order } = require("./account-fixtures.cjs");
const number = (n) => "LK00000000" + n + "KR";
const items = [
  {
    id: 31,
    title: "Pouch",
    vendor: "QA Studio",
    price: "15.00",
    quantity: 2,
    current_quantity: 2,
    variant_id: null,
  },
];
const data = {
  admin_graphql_api_id: order.id,
  name: order.name,
  id: 123,
  email: user.email,
  processed_at: order.processedAt,
  cancelled_at: null,
  total_price: "30.00",
  currency: "USD",
  financial_status: "paid",
  fulfillment_status: "fulfilled",
  line_items: items,
  fulfillments: [1, 2].map((n) => ({
    id: n,
    status: "success",
    tracking_number: number(n),
    tracking_company: "Korea Post",
    tracking_url: "https://untrusted.invalid",
    shipment_status: "delivered",
    line_items: [{ id: 31, quantity: 1 }],
    private: "PRIVATE",
  })),
};
module.exports = function parcelResponse(url, init, scenario) {
  if (url.includes("/admin/oauth/access_token"))
    return Response.json({ access_token: "offline-admin", expires_in: 3600 });
  if (url.includes("/orders.json?")) {
    if (scenario === "parcels-order-outage") return Response.json({}, { status: 503 });
    const own = scenario === "parcels-cancelled"
      ? { ...data, cancelled_at: "2026-10-18T00:00:00Z", financial_status: "refunded" }
      : data;
    return Response.json({
      orders: [
        ...(scenario === "parcels-empty" ? [] : [own]),
        { ...data, email: "other-buyer@example.invalid", admin_graphql_api_id: "other", name: "PRIVATE" },
      ],
    });
  }
  if (url.includes("/admin/api/") && url.endsWith("/graphql.json")) {
    if (!String(init?.body).includes("CheckSubscription")) throw Error("Unexpected admin query");
    return Response.json({
      data: {
        customers: {
          edges: [
            {
              node: {
                tags: [],
                defaultEmailAddress: { emailAddress: user.email, marketingState: "SUBSCRIBED" },
              },
            },
          ],
        },
      },
    });
  }
  if (url.includes("/rest/v1/rpc/order_window_states")) {
    return Response.json([{ shopify_id: order.id, cancel_until: null, cancel_pending: false }]);
  }
  if (url.includes("/rest/v1/rpc/buyer_shipments")) {
    if (scenario === "parcels-unavailable") return Response.json({ message: "offline" }, { status: 503 });
    const { p_ids } = JSON.parse(init.body);
    if (p_ids.length !== 1 || p_ids[0] !== order.id) throw Error("Invalid buyer batch");
    return Response.json(
      [1, 2].map((n) => ({
        orderId: order.id,
        fulfillmentId: "gid://shopify/Fulfillment/" + n,
        number: number(n),
        lines: { "gid://shopify/LineItem/31": 1 },
        status: n === 1 ? "delivered" : "exception",
        deliveredOn: n === 1 ? "2026-12-20" : null,
        deliveredAt: null,
      })),
    );
  }
  if (url.includes("/rest/v1/artist_orders"))
    return Response.json([{ shopify_order_id: order.id, artist_name: "QA Studio", status: "shipped" }]);
  if (url.includes("/rest/v1/shopify_token_cache")) return Response.json(null);
};
