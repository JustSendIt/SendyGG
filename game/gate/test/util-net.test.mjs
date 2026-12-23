/** util.netWide: the wider unit a day's budgets count by (an IPv4 address as it is, an IPv6 /48). */
import { test } from "node:test";
import assert from "node:assert/strict";
import { netKey, netTag, netWide, ipTag } from "../../sendrh/util.mjs";

test("netWide: an IPv4 address is itself; an IPv6 address is its /48, so one line's /64s count together", () => {
  assert.equal(netWide("203.0.113.9"), "203.0.113.9");
  assert.equal(netWide("::ffff:203.0.113.9"), "203.0.113.9");
  assert.equal(netKey("2001:db8:12:3456:1:2:3:4"), "2001:db8:12:3456::/64");
  assert.equal(netWide("2001:db8:12:3456:1:2:3:4"), "2001:db8:12::/48");
  assert.equal(netWide("2001:db8:12:ffff::1"), "2001:db8:12::/48", "another /64 of the same line");
  assert.notEqual(netWide("2001:db8:13:3456::1"), netWide("2001:db8:12:3456::1"));
  assert.equal(netWide("2001:db8::1"), "2001:db8:0::/48");
  assert.equal(netWide(""), "");
});

test("netTag: read from the tunnel's header only when the peer is the tunnel; a tag, never the address", () => {
  const keep = { PUBLIC_ORIGIN: process.env.PUBLIC_ORIGIN, TRUST_PROXY: process.env.TRUST_PROXY };
  process.env.PUBLIC_ORIGIN = "https://play.example.test";
  delete process.env.TRUST_PROXY;
  try {
    const via = (ip, peer = "127.0.0.1") => ({ socket: { remoteAddress: peer }, headers: { "cf-connecting-ip": ip } });
    const a = netTag(via("2001:db8:12:1::1"));
    assert.match(a, /^net:[\w-]{10,}$/);
    assert.ok(!a.includes("2001"));
    assert.equal(netTag(via("2001:db8:12:2::9")), a, "two /64s of one /48");
    assert.notEqual(ipTag(via("2001:db8:12:2::9")), ipTag(via("2001:db8:12:1::1")));
    assert.notEqual(netTag(via("2001:db8:99:1::1")), a);
    // a header from a peer that is not the tunnel is not believed: the peer's own address counts
    assert.equal(netTag(via("2001:db8:12:1::1", "198.51.100.4")), netTag(via("2001:db8:77::1", "198.51.100.4")));
  } finally {
    for (const [k, v] of Object.entries(keep)) v === undefined ? delete process.env[k] : (process.env[k] = v);
  }
});
