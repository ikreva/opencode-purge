import test from "node:test"
import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

import { createTranslator, localeIdOf, normalizeLocale, translateFromTable } from "../packages/core/i18n.js"
import { loadMergedLocales } from "../scripts/build.mjs"

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")

function placeholders(str) {
  const set = new Set()
  String(str).replace(/\{\{(\w+)\}\}/g, (_, n) => {
    set.add(n)
    return ""
  })
  return [...set].sort()
}

test("i18n: merged opencode dictionaries have exact zh/en key and placeholder parity", () => {
  for (const target of ["opencode"]) {
    const { zh, en } = loadMergedLocales(target)
    const zhKeys = Object.keys(zh).sort()
    const enKeys = Object.keys(en).sort()
    assert.deepEqual(zhKeys, enKeys, `${target} zh/en keys must match`)
    for (const key of zhKeys) {
      assert.ok(key.startsWith("purge."), `key must start with purge.: ${key}`)
      assert.equal(typeof zh[key], "string")
      assert.equal(typeof en[key], "string")
      assert.ok(zh[key].length > 0)
      assert.ok(en[key].length > 0)
      assert.deepEqual(placeholders(zh[key]), placeholders(en[key]), `${target} placeholders mismatch for ${key}`)
    }
  }
})

test("i18n: literal replacement prevents $& backreference injection", () => {
  const dicts = { zh: { "purge.toast.error": "操作失败：{{message}}" }, en: { "purge.toast.error": "Failed: {{message}}" } }
  assert.equal(translateFromTable(dicts, "zh", "purge.toast.error", { message: "$& $1 $$" }), "操作失败：$& $1 $$")
  const tr = createTranslator(dicts, "zh-CN")
  assert.equal(tr.lang, "zh")
  assert.equal(tr.t("purge.toast.error", { message: "boom" }), "操作失败：boom")
  assert.equal(normalizeLocale("zh_CN.UTF-8"), "zh-CN")
  assert.equal(localeIdOf("zh-HK"), "zh")
  assert.equal(localeIdOf("en-US"), "en")
})

test("i18n: no shipped source branches on navigator.language", () => {
  const files = [path.join(ROOT, "dist", "opencode-purge", "gui", "init.js")]
  for (const file of files) {
    assert.equal(fs.readFileSync(file, "utf8").includes("navigator.language"), false, file)
  }
})
