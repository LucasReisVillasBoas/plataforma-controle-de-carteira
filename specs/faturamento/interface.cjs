// Run against a local build or the synthetic Vercel preview.
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
(async () => {
  const origin = process.env.TUA_TEST_BASE || "http://127.0.0.1:4183";
  const browser = await chromium.launch({
    headless: true,
    ...(process.env.TUA_TEST_BROWSER
      ? { executablePath: process.env.TUA_TEST_BROWSER }
      : {}),
  });
  try {
    const page = await browser.newPage();
    await page.goto(origin + "/demonstracao");
    await page.getByRole("heading", { name: "Fila de vencimentos" }).waitFor();
    await page.getByLabel("Buscar", { exact: true }).fill("Aurora");
    await page.getByRole("button", { name: "Abrir Aurora Design" }).click();
    await page.reload();
    await page.getByRole("heading", { name: "Aurora Design" }).waitFor();
    assert.match(page.url(), /competencia=2026-12/);
    await page
      .getByRole("button", { name: "Solicitar consulta ao Galt" })
      .click();
    await page.getByText("Fonte indisponível", { exact: true }).waitFor();
    await page
      .getByLabel("Arquivo anterior")
      .setInputFiles({
        name: "antes.csv",
        mimeType: "text/csv",
        buffer: Buffer.from("identificador;centavos\nEX001;10000\nEX002;20000"),
      });
    await page
      .getByLabel("Arquivo atual")
      .setInputFiles({
        name: "atual.csv",
        mimeType: "text/csv",
        buffer: Buffer.from("identificador;centavos\nEX001;12000\nEX003;20000"),
      });
    await page.getByText("3 diferenças.", { exact: false }).waitFor();
    await page.locator('[name="mesAnterior"]').fill("2026-11");
    await page.locator('[name="mesAtual"]').fill("2026-12");
    await page.getByRole("button", { name: "Solicitar conferência" }).click();
    await page
      .getByText("Dados de ensaio. Diferença de 2000 centavos.", {
        exact: true,
      })
      .waitFor();
    await page
      .getByRole("button", { name: "Voltar à fila", exact: false })
      .click();
    assert.equal(
      await page.getByLabel("Buscar", { exact: true }).inputValue(),
      "Aurora",
    );
    await page.setViewportSize({ width: 390, height: 844 });
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth + 1,
      ),
    );
    console.log(
      "OK: fila, deep link, recarga, consulta, CSV, de-para e celular.",
    );
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
