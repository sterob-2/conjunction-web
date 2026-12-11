import { test } from "node:test";
import assert from "node:assert/strict";
import { codeOfFragment } from "../assets/js/code-page.js";

test("the fragment's code in its own case, without spaces and dashes, because Unity looks codes up by case", () => {
    assert.equal(codeOfFragment("#ab-cd 12"), "abcd12");
    assert.equal(codeOfFragment("#qwerty"), "qwerty");
});

test("a link without a code carries none", () => {
    assert.equal(codeOfFragment(""), "");
    assert.equal(codeOfFragment("#"), "");
});
