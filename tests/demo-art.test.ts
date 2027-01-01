import assert from "node:assert/strict";
import { test } from "node:test";
import { DuckDBInstance } from "@duckdb/node-api";
import { januaryEarthquakes, retailMonthlySales } from "../src/demo-art";

async function rows(sql: string) {
  const connection = await (await DuckDBInstance.create(":memory:")).connect();
  try {
    return (await connection.runAndReadAll(sql)).getRowObjectsJson();
  } finally {
    connection.closeSync();
  }
}

test("retail artwork matches monthly sales in the example file", async () => {
  const result = await rows("select sum(sales_usd)::bigint as sales from 'public/retail.csv' group by month order by month");
  assert.deepEqual(result.map(row => Number(row.sales)), retailMonthlySales);
});

test("earthquake artwork plots every event in the example file", async () => {
  const result = await rows(`select round(longitude::double, 1) as lon, round(latitude::double, 1) as lat, round(mag::double, 1) as mag
    from 'public/earthquakes.parquet' order by time, longitude`);
  assert.deepEqual(result.map(row => [Number(row.lon), Number(row.lat), Number(row.mag)]), januaryEarthquakes);
});
