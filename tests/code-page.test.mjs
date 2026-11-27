import { test } from "node:test";
import assert from "node:assert/strict";
import { codeOfFragment } from "../assets/js/code-page.js";

test("the fragment's code, in capitals, without spaces and dashes", () => {
    assert.equal(codeOfFragment("#ab-cd 12"), "ABCD12");
});

test("a link without a code carries none", () => {
    assert.equal(codeOfFragment(""), "");
    assert.equal(codeOfFragment("#"), "");
});
