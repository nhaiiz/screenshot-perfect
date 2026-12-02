import assert from "node:assert/strict";

const [, , psql, port] = process.argv;
if (!psql || !port || !/^\d{1,5}$/.test(port)) throw new Error("Expected an isolated local PostgreSQL connection");
const args = [psql, "-X", "-w", "-qAt", "-v", "ON_ERROR_STOP=1", "-h", "127.0.0.1", "-p", port, "-U", "postgres", "-d", "postgres"];
const admin = "61000000-0000-4000-8000-000000000003";
const customer = "61000000-0000-4000-8000-000000000002";
const bag = "61200000-0000-4000-8000-000000000001";
const ticket = (n: number) => "61300000-0000-4000-8000-" + String(n).padStart(12, "0");
function asUser(id: string, method: "otp" | "password", sql: string) {
  const claims = JSON.stringify({
    sub: id, role: "authenticated", is_anonymous: false,
    email: "fixture@example.test", cbt_email_verified: true,
    cbt_customer_otp: method === "otp", amr: [{ method }],
  });
  return `SET SESSION AUTHORIZATION authenticator; SET ROLE authenticated;
    SET request.jwt.claims TO '${claims}'; ${sql};`;
}
async function query(sql: string) {
  const proc = Bun.spawn([...args, "-c", sql], { stdout: "pipe", stderr: "pipe" });
  const [stdout, stderr, code] = await Promise.all([
    new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited,
  ]);
  return { stdout: stdout.trim(), stderr, code };
}
async function checked(sql: string) {
  const result = await query(sql);
  assert.equal(result.code, 0, result.stderr);
  return result.stdout;
}
async function overlap(first: string, second: string, secondError?: string) {
  const holder = Bun.spawn(args, { stdin: "pipe", stdout: "pipe", stderr: "inherit" });
  const reader = holder.stdout.getReader();
  let waiter: ReturnType<typeof query> | undefined;
  try {
    holder.stdin.write(`BEGIN;\n${first}\n\\echo L01_LOCK_HELD\n`);
    await holder.stdin.flush();
    const decoder = new TextDecoder();
    let output = "";
    while (!output.includes("L01_LOCK_HELD")) {
      const chunk = await Promise.race([reader.read(), Bun.sleep(5000).then(() => null)]);
      assert.ok(chunk && !chunk.done, "First transaction failed to hold its lock");
      output += decoder.decode(chunk.value, { stream: true });
    }
    waiter = query("SET application_name='l01_test_waiter'; SET statement_timeout='8s'; " + second);
    const deadline = Date.now() + 5000;
    for (;;) {
      if (await checked(`SELECT EXISTS(SELECT FROM pg_stat_activity
        WHERE application_name='l01_test_waiter' AND cardinality(pg_blocking_pids(pid))>0)`) === "t") break;
      assert.ok(Date.now() < deadline, "Second transaction did not block");
      await Bun.sleep(25);
    }
    holder.stdin.write("COMMIT;\n\\q\n");
    await holder.stdin.flush();
    holder.stdin.end();
    assert.equal(await holder.exited, 0);
    const result = await waiter;
    if (secondError) {
      assert.notEqual(result.code, 0);
      assert.ok(result.stderr.includes(secondError), result.stderr);
    } else {
      assert.equal(result.code, 0, result.stderr);
    }
  } finally {
    if (holder.exitCode === null) holder.kill();
    await waiter;
    reader.releaseLock();
  }
}

const directory = await checked("SHOW data_directory");
assert.match(directory, /[/\\]\.l01-pg[^/\\]*$/);
assert.equal(await checked("SELECT count(*) FROM cbt_loyalty.campaigns WHERE id='61100000-0000-4000-8000-000000000001'"), "1");
function reconcile(n: number, kind: "pickup" | "payment") {
  return asUser(admin, "password", `SELECT public.admin_reconcile_v1('${ticket(n)}','${kind}',
    ${kind === "pickup" ? "'confirmed',NULL" : "'reconciled',30000"},
    'manual','Concurrent synthetic fixture',0,gen_random_uuid())`);
}
if (process.argv.includes("--settlement")) {
  const held = await checked(`SELECT d.reservation_id FROM cbt_loyalty.redemptions d
    JOIN cbt_loyalty.cards c ON c.id=d.card_id WHERE c.customer_id='${customer}' AND d.released_at IS NULL`);
  assert.match(held, /^[\da-f-]{36}$/);
  await checked(`UPDATE cbt_reservation.reservations SET pickup_starts_at=now()-interval '2 minutes',
    pickup_ends_at=now()+interval '1 hour' WHERE id='${held}'`);
  const operation = (kind: "payment" | "pickup") => asUser(admin, "password",
    `SELECT public.admin_reconcile_v1('${held}','${kind}',
       ${kind === "payment" ? "'reconciled',0" : "'confirmed',NULL"},
       'manual','Concurrent reward fulfillment',0,gen_random_uuid())`);
  await overlap(operation("payment"), operation("pickup"));
  assert.equal(await checked(`SELECT count(*) FROM cbt_loyalty.settlement_obligations
    WHERE reservation_id='${held}' AND partner_settlement_vnd=27317 AND vnvh_funding_obligation_vnd=27317`), "1");
  assert.equal(await checked(`SELECT collected_amount_vnd FROM cbt_admin_lite.reconciliation_history
    WHERE reservation_id='${held}' AND kind='payment'`), "0");
  console.log("ok concurrent official reconciliation recognizes exactly one contractual obligation and zero cash");
  process.exit(0);
}
await overlap(reconcile(8, "pickup"), reconcile(8, "payment"));
assert.equal(await checked(`SELECT count(*) FROM cbt_loyalty.ledger WHERE reservation_id='${ticket(8)}' AND outcome='earned'`), "1");
await checked(reconcile(9, "pickup"));
await checked(reconcile(12, "pickup"));
await overlap(reconcile(9, "payment"), reconcile(12, "payment"));
assert.equal(await checked(`SELECT stamps FROM cbt_loyalty.cards WHERE customer_id='61000000-0000-4000-8000-000000000005'`), "3");
assert.equal(await checked(`SELECT count(*) FROM cbt_loyalty.rewards r JOIN cbt_loyalty.cards c ON r.card_id=c.id
  WHERE c.customer_id='61000000-0000-4000-8000-000000000005'`), "1");
console.log("ok concurrent pickup/payment and cross-reservation account serialization");

// Confirmed stamps occupy slots before outstanding reports.
const dId = "61000000-0000-4000-8000-000000000005";
const dCard = await checked(asUser(dId,"otp","SELECT public.get_my_loyalty_v1()"));
assert.deepEqual(JSON.parse(dCard).reward.state, "available");
assert.equal(JSON.parse(dCard).pendingStamps, 0);

const card = await checked(`SELECT id FROM cbt_loyalty.cards WHERE customer_id='${customer}'`);
assert.match(card, /^[\da-f-]{36}$/);
const before = Number(await checked(`SELECT stock FROM public.rescue_bags WHERE id='${bag}'`));

const attempt = () => asUser(customer, "otp",
  `SELECT public.redeem_my_loyalty_v1('${card}','${bag}',gen_random_uuid())`);
await overlap(attempt(), attempt(), "REWARD_UNAVAILABLE");
assert.equal(await checked(`SELECT count(*) FROM cbt_loyalty.redemptions
  WHERE card_id='${card}' AND released_at IS NULL`), "1");
assert.equal(Number(await checked(`SELECT stock FROM public.rescue_bags WHERE id='${bag}'`)), before - 1);
assert.equal(await checked(`SELECT count(*) FROM cbt_email.reservation_confirmation o
  JOIN cbt_loyalty.redemptions d ON d.reservation_id=o.reservation_id
  WHERE d.card_id='${card}' AND d.released_at IS NULL`), "1");
console.log("ok concurrent reward attempts consume stock and enqueue exactly once");

const cId = "61000000-0000-4000-8000-000000000004";
const reportStore = "10000000-0000-4000-8000-000000000001";
const pin = await checked(`SELECT version FROM cbt_pickup.store_pins WHERE store_id='${reportStore}'`);
assert.match(pin, /^[\da-f-]{36}$/);
await checked(`INSERT INTO cbt_reservation.reservations
  (id,customer_id,bag_id,store_id,idempotency_key,quantity,unit_price_vnd,bag_title,store_name,
   customer_display_name,pickup_address,pickup_starts_at,pickup_ends_at,created_at)
  SELECT x,'${cId}',bag_id,store_id,gen_random_uuid(),1,30000,bag_title,store_name,
    customer_display_name,pickup_address,pickup_starts_at,pickup_ends_at,created_at
  FROM cbt_reservation.reservations CROSS JOIN unnest(ARRAY['${ticket(13)}'::uuid,'${ticket(14)}'::uuid]) x
  WHERE id='${ticket(6)}'`);
function report(n: number) {
  return `SET ROLE service_role; SELECT public.report_store_pickup_quantity_v1('${ticket(n)}','${reportStore}',
    '${pin}',clock_timestamp()+interval '3 minutes',gen_random_uuid(),1);`;
}
await overlap(report(13), report(14));
await checked(reconcile(13,"payment"));
await checked(asUser(admin,"password", `SELECT public.admin_reconcile_v1('${ticket(13)}','payment','pending',
  NULL,'manual','Awaiting additional evidence',1,gen_random_uuid())`));
assert.equal(JSON.parse(await checked(asUser(cId,"otp","SELECT public.get_my_loyalty_v1()"))).pendingStamps, 2);
await overlap(reconcile(14,"payment"), reconcile(14,"pickup"));
const after = JSON.parse(await checked(asUser(cId,"otp","SELECT public.get_my_loyalty_v1()")));
assert.equal(after.pendingStamps, 1);
assert.equal(after.confirmedStamps, 1);
assert.equal(after.displayedStamps, 2);
assert.equal(await checked(`SELECT count(*) FROM cbt_loyalty.ledger WHERE reservation_id='${ticket(14)}'
  AND outcome IN ('pending','earned')`), "2");
console.log("ok concurrent authorized reports and reconciliation preserve source and pending state");

const lastBag = "61200000-0000-4000-8000-000000000099";
await checked(`INSERT INTO public.rescue_bags(id,store_id,title,original_price,min_value,rescue_price,stock)
  SELECT '${lastBag}',store_id,'Last unit fixture',original_price,min_value,rescue_price,1
  FROM public.rescue_bags WHERE id='${bag}';
  INSERT INTO cbt_reservation.bag_schedules
   (bag_id,published_at,published_by,pickup_starts_at,pickup_ends_at,intake_changed_at,intake_changed_by)
  SELECT '${lastBag}',published_at,published_by,pickup_starts_at+interval '2 days',pickup_ends_at+interval '2 days',intake_changed_at,intake_changed_by
  FROM cbt_reservation.bag_schedules WHERE bag_id='${bag}'`);
const paid = (id: string) => asUser(id, "otp",
  `SELECT public.create_reservation_v1('${lastBag}',1,gen_random_uuid())`);
await overlap(paid(cId), paid(dId), "STOCK_UNAVAILABLE");
assert.equal(await checked(`SELECT stock FROM public.rescue_bags WHERE id='${lastBag}'`), "0");
assert.equal(await checked(`SELECT count(*) FROM cbt_reservation.reservations WHERE bag_id='${lastBag}'`), "1");
console.log("ok ordinary customers compete for the last unit with exactly one paid reservation");
