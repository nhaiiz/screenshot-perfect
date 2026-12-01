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
await overlap(reconcile(8, "pickup"), reconcile(8, "payment"));
assert.equal(await checked(`SELECT count(*) FROM cbt_loyalty.ledger WHERE reservation_id='${ticket(8)}' AND outcome='earned'`), "1");
await checked(reconcile(9, "pickup"));
await checked(reconcile(12, "pickup"));
await overlap(reconcile(9, "payment"), reconcile(12, "payment"));
assert.equal(await checked(`SELECT stamps FROM cbt_loyalty.cards WHERE customer_id='61000000-0000-4000-8000-000000000005'`), "3");
assert.equal(await checked(`SELECT count(*) FROM cbt_loyalty.rewards r JOIN cbt_loyalty.cards c ON r.card_id=c.id
  WHERE c.customer_id='61000000-0000-4000-8000-000000000005'`), "1");
console.log("ok concurrent pickup/payment and cross-reservation account serialization");

const card = await checked(`SELECT id FROM cbt_loyalty.cards WHERE customer_id='${customer}'`);
assert.match(card, /^[\da-f-]{36}$/);
const before = Number(await checked(`SELECT stock FROM public.rescue_bags WHERE id='${bag}'`));
await checked(`CREATE FUNCTION cbt_loyalty.fixture_hold(card uuid,bag uuid,key uuid) RETURNS jsonb
  LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,pg_temp
  AS $$ SELECT cbt_loyalty.hold_reward(card,bag,key) $$;
  REVOKE ALL ON FUNCTION cbt_loyalty.fixture_hold(uuid,uuid,uuid) FROM PUBLIC;
  GRANT USAGE ON SCHEMA cbt_loyalty TO authenticated;
  GRANT EXECUTE ON FUNCTION cbt_loyalty.fixture_hold(uuid,uuid,uuid) TO authenticated`);
try {
  const attempt = () => asUser(customer, "otp",
    `SELECT cbt_loyalty.fixture_hold('${card}','${bag}',gen_random_uuid())`);
  await overlap(attempt(), attempt(), "REWARD_UNAVAILABLE");
  assert.equal(await checked(`SELECT count(*) FROM cbt_loyalty.redemptions WHERE card_id='${card}' AND released_at IS NULL`), "1");
  assert.equal(Number(await checked(`SELECT stock FROM public.rescue_bags WHERE id='${bag}'`)), before - 1);
  assert.equal(await checked(`SELECT count(*) FROM cbt_email.reservation_confirmation o
    JOIN cbt_loyalty.redemptions d ON d.reservation_id=o.reservation_id WHERE d.card_id='${card}'`), "1");
  console.log("ok concurrent reward attempts consume stock and enqueue exactly once");
} finally {
  await checked(`DROP FUNCTION cbt_loyalty.fixture_hold(uuid,uuid,uuid);
    REVOKE USAGE ON SCHEMA cbt_loyalty FROM authenticated`);
}
