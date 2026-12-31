#!/usr/bin/env node
// Lists answered from the copy on a device (app/src/lib/localQuery.js) must come out like the server's. No server needed.
import { localQuery } from "../../app/src/lib/localQuery.js";
let failed = 0;
const is = (what, got, want) => { const ok = JSON.stringify(got) === JSON.stringify(want); console.log((ok ? "PASS " : "FAIL ") + what + (ok ? "" : `: got ${JSON.stringify(got)}, wanted ${JSON.stringify(want)}`)); if (!ok) failed++; };
const rows = [{ id: "a", n: 10, s: "B", ok: true, t: "2027-01-02" }, { id: "b", n: 9, s: "", ok: false, t: "2027-01-03" }, { id: "c", n: 10, s: "A", t: "2027-01-01" }], ids = (...a) => localQuery(rows, ...a).map((r) => r.id).join("");
is("nothing asked: all, in the stored order", ids(), "abc");
is("one field", ids({ n: 10 }), "ac");
is("two fields", ids({ n: 10, s: "A" }), "c");
is("undefined is not a condition", ids({ n: undefined }), "abc");
is("a field that is not set is false", ids({ ok: false }), "bc");
is("empty", ids({ s: "" }), "b");
is("numbers are sorted as numbers", ids({}, "n,s"), "bca");
is("newest first", ids({}, "-t"), "bac");
is("at most", ids({}, "-t", 2), "ba");
is("the stored list is not changed", rows.map((r) => r.id).join(""), "abc");
console.log(failed ? `${failed} FAILED` : "ALL PASSED");
process.exit(failed ? 1 : 0);
