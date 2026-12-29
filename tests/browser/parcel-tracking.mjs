import assert from "node:assert/strict";
import { join } from "node:path";
import account from "./account-fixtures.cjs";

// Exercise both Next endpoints. Only upstream Shopify and Supabase are replaced by purchase-preload.
export async function checkParcelTracking({ check, page, context, goto, output, setScenario }) {
  setScenario("parcels");
  const token = Buffer.from(JSON.stringify(account.session)).toString("base64url");
  await context.addCookies([
    { name: "sb-zijvqethklunvydtqmak-auth-token", value: "base64-" + token, domain: "localhost", path: "/" },
  ]);
  const clipboard = [];
  await page.exposeFunction("recordParcelNumber", (value) => clipboard.push(value));
  await page.addInitScript(() =>
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: (number) => window.recordParcelNumber(number) },
    }),
  );
  const requests = [];
  let lookups = 0;
  page.on("request", (req) => {
    if (/epost\.go\.kr|17track/i.test(req.url())) requests.push(req.url());
    if (new URL(req.url()).pathname === "/api/track-order") lookups++;
  });
  const paths = ["/account/orders/" + encodeURIComponent(account.order.id), "/order-lookup"];
  for (const path of paths) {
    await check("Parcel proof on " + path, async () => {
      const lookup = path === "/order-lookup";
      const response = page.waitForResponse(
        (r) => new URL(r.url()).pathname === (lookup ? "/api/track-order" : "/api/orders"),
      );
      await goto(path);
      const data = await response;
      assert.equal(data.status(), 200, await data.text());
      assert.match(data.headers()["cache-control"], /no-store/);
      const { orders } = await data.json();
      assert.equal(orders.length, 1);
      const [order] = orders;
      assert.equal(order.wmsStatus, "shipped");
      assert.equal(order.deliveredAt, null);
      assert.equal(order.tracking, null);
      assert.equal(order.fulfillments, undefined);
      assert.equal(order.packages[0].shipments.length, 2);
      assert.equal(order.packages[0].shipments[1].status, "exception");
      assert.doesNotMatch(JSON.stringify(orders), /PRIVATE|other-buyer|untrusted/);
      const region = page.getByRole("region", { name: "Shipment tracking" });
      await region.getByText("LK000000001KR", { exact: true }).waitFor();
      assert.equal(await region.getByRole("link").count(), 2);
      for (const link of await region.getByRole("link").all()) {
        assert.equal(await link.getAttribute("href"), "https://ems.epost.go.kr/front.Tracking01Eng.postal");
        assert.equal(await link.getAttribute("target"), "_blank");
        assert.match(await link.getAttribute("rel"), /noopener/);
      }
      assert.match(await region.innerText(), /Delivery update needed/);
      assert.match(await region.innerText(), /Dec 20, 2026/);
      await region.getByRole("button", { name: "Copy tracking number LK000000001KR" }).click();
      await region.getByText("Copied", { exact: true }).waitFor();
      assert.equal(clipboard.at(-1), "LK000000001KR");
      await page.evaluate(() => Object.defineProperty(navigator, "clipboard", { value: undefined }));
      await region.getByRole("button", { name: "Copy tracking number LK000000002KR" }).click();
      await region.getByText(/copy it manually/).waitFor();
      for (const width of [320, 390, 1280]) {
        await page.setViewportSize({ width, height: 860 });
        await page.evaluate(() => document.fonts.ready);
        await region.scrollIntoViewIfNeeded();
        const layout = await region.evaluate((el) => {
          const rects = [...el.querySelectorAll("a,button")].map((node) => node.getBoundingClientRect());
          return {
            content: el.scrollWidth,
            available: el.clientWidth,
            page: document.documentElement.scrollWidth,
            targets: rects.every(
              (r) => r.left >= 0 && r.right <= window.innerWidth + 1 && r.height >= 43 && r.width >= 43,
            ),
          };
        });
        assert.ok(
          layout.targets && layout.page <= width && layout.content <= layout.available + 1,
          JSON.stringify({ path, width, layout }),
        );
        await page.screenshot({
          path: join(output, (lookup ? "lookup" : "account") + "-" + width + ".png"),
          fullPage: true,
        });
      }
    });
  }
  await check(
    "Temporary parcel outage cannot turn a Shopify delivery summary into carrier evidence",
    async () => {
      setScenario("parcels-unavailable");
      const request = page.waitForResponse((r) => new URL(r.url()).pathname === "/api/orders");
      await goto(paths[0]);
      const response = await request;
      assert.equal(response.status(), 200);
      const {
        orders: [order],
      } = await response.json();
      assert.equal(order.deliveredAt, null);
      assert.equal(order.wmsStatus, "shipped");
      assert.deepEqual(
        order.packages[0].shipments.map((p) => p.status),
        ["dispatched", "dispatched"],
      );
      const region = page.getByRole("region", { name: "Shipment tracking" });
      await region.getByText("LK000000001KR", { exact: true }).waitFor();
      assert.equal(await region.getByText("Shipped", { exact: true }).count(), 2);
      assert.doesNotMatch(await region.innerText(), /Delivered|Dec 20|In transit/);
    },
  );
  for (const scenario of ["parcels-cancelled", "parcels-empty"]) {
    await check("Tracking distinguishes shipments from order history · " + scenario, async () => {
      setScenario(scenario);
      await page.setViewportSize({ width: scenario === "parcels-empty" ? 1280 : 320, height: 850 });
      const previous = lookups;
      const tracking = page.waitForResponse((r) => new URL(r.url()).pathname === "/api/track-order");
      await goto("/order-lookup");
      const response = await tracking;
      assert.equal(lookups - previous, 1, "One automatic lookup per visit");
      assert.equal(response.status(), 200);
      assert.deepEqual((await response.json()).orders, []);
      assert.equal(await page.getByRole("heading", { name: "No orders to track" }).count(), 1);
      assert.doesNotMatch(await page.locator("body").innerText(), /No orders found|PRIVATE|LK000000001KR/);
      const history = page.getByRole("link", { name: "View order history", exact: true });
      const box = await history.boundingBox();
      assert.ok(box && box.height >= 44 && box.x >= 0 && box.x + box.width <= page.viewportSize().width);
      const accountRequest = page.waitForResponse((r) => new URL(r.url()).pathname === "/api/orders");
      await history.click();
      const { orders } = await (await accountRequest).json();
      const heading = page.getByRole("heading", { name: "My Orders" });
      await heading.waitFor();
      assert.equal(new URL(page.url()).pathname, "/account");
      assert.equal(new URL(page.url()).hash, "#" + await heading.getAttribute("id"));
      if (scenario === "parcels-cancelled") {
        assert.equal(orders.length, 1);
        assert.equal(orders[0].id, account.order.id);
        assert.equal(orders[0].financialStatus, "REFUNDED");
        assert.deepEqual(orders[0].packages, []);
        await page.getByText("Cancelled", { exact: true }).first().waitFor();
      } else {
        assert.deepEqual(orders, []);
      }
      assert.doesNotMatch(await page.locator("body").innerText(), /active orders?|PRIVATE|LK000000001KR/);
    });
  }
  await check("Order lookup errors allow one retry without showing an empty history", async () => {
    setScenario("parcels-order-outage");
    const previous = lookups;
    await goto("/order-lookup");
    await page.getByRole("alert").filter({ hasText: /try again/i }).waitFor();
    assert.equal(await page.getByRole("heading", { name: "No orders to track" }).count(), 0);
    setScenario("parcels");
    await page.getByRole("button", { name: /Track My Orders/ }).click();
    await page.getByRole("region", { name: "Shipment tracking" }).waitFor();
    assert.equal(lookups - previous, 2);
    assert.equal(await page.getByRole("link", { name: "View order history" }).count(), 1);
  });
  assert.deepEqual(requests, []);
}
