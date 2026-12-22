import { test, expect } from "@playwright/test";

const questions = [
  "How do donations work?",
  "What are Stroops?",
  "How do I get testnet XLM?",
  "Are donations refundable?",
  "Which wallet do I need?",
  "Who can claim a campaign's funds?",
  "What are the fees?",
  "How can I verify activity on-chain?",
  "What is Soroban?",
];

test.describe("FAQ page", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/faq");
  });

  test("lists every question with the first answer expanded by default", async ({ page }) => {
    await expect(
      page.getByRole("heading", { name: "Frequently Asked Questions", level: 1 }),
    ).toBeVisible();

    for (const [index, question] of questions.entries()) {
      await expect(page.getByRole("button", { name: question, exact: true })).toHaveAttribute(
        "aria-expanded",
        index === 0 ? "true" : "false",
      );
    }

    await expect(
      page.getByText(/transfers tokens into the campaign's smart contract/i),
    ).toBeVisible();
  });

  test("expands a collapsed answer with a mouse click", async ({ page }) => {
    const button = page.getByRole("button", { name: "What are Stroops?", exact: true });

    await button.click();

    await expect(button).toHaveAttribute("aria-expanded", "true");
    await expect(page.getByText(/smallest unit of a Stellar asset/i)).toBeVisible();
  });

  test("expands a collapsed answer with the keyboard", async ({ page }) => {
    const button = page.getByRole("button", { name: "Are donations refundable?", exact: true });

    await button.focus();
    await button.press("Enter");

    await expect(button).toHaveAttribute("aria-expanded", "true");
    await expect(page.getByText(/on-chain transfers are final/i)).toBeVisible();
  });

  test("exposes the in-page transaction history link without leaving the site", async ({
    page,
  }) => {
    await page.getByRole("button", { name: "How can I verify activity on-chain?" }).click();

    const activityLink = page.getByRole("link", { name: "Transaction History" });
    await expect(activityLink).toHaveAttribute("href", "/activity");
    await expect(page).toHaveURL(/\/faq$/);
  });
});
