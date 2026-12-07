import test from "node:test";
import assert from "node:assert/strict";
import { calendarLayout } from "../src/calendarLayout.ts";

test("calendar fills each row with one door per question across viewport widths", () => {
  for (let count = 0; count <= 150; count++) {
    for (const width of [0, 100, 320, 480, 700, 1000, 1600]) {
      const { columns, spans } = calendarLayout(count, width, 110, 12);
      assert.equal(spans.length, count);
      let rowWidth = 0;
      for (const span of spans) {
        assert.ok(span === 1 || span === 2);
        rowWidth += span;
        assert.ok(rowWidth <= columns);
        if (rowWidth === columns) rowWidth = 0;
      }
      assert.equal(rowWidth, 0, `count=${count} width=${width}`);
    }
  }
});