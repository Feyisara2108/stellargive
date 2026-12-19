import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@/test/render";
import { axe, toHaveNoViolations } from "jest-axe";
import { CreateCampaignForm } from "./CreateCampaignForm";

expect.extend(toHaveNoViolations);

// Mutable so individual tests can drive the mutation into a pending state
// without re-mocking the module.
const createCampaignState = vi.hoisted(() => ({
  mutateAsync: vi.fn(),
  isPending: false,
}));

const resolvedNameState = vi.hoisted(() => ({
  data: null as string | null,
  isFetching: false,
}));

vi.mock("@/hooks/useSoroban", async () => {
  const { createSorobanMock } = await import("@/test/mockSoroban");
  return createSorobanMock({
    useCreateCampaign: () => createCampaignState,
    useResolvedName: () => resolvedNameState,
  });
});

const pushMock = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: pushMock }),
  useSearchParams: vi.fn().mockReturnValue({ get: vi.fn() }),
}));

import { WalletContext } from "@/lib/WalletProvider";

vi.mock("./TokenSelector", () => ({
  TokenSelector: ({ value, onChange }: any) => (
    <div data-testid="token-selector">
      <button onClick={() => onChange("NATIVE")}>Select Token</button>
      <span>Current: {value}</span>
    </div>
  ),
  PREDEFINED_TOKENS: [{ address: "NATIVE", symbol: "XLM" }],
}));

// A real, checksum-valid Ed25519 Stellar public key (StrKey.isValidEd25519PublicKey === true).
const VALID_BENEFICIARY = "GCJIQPIC4TD33PSVHU42IOJS4FVPBBAQHWWOWHUDDMQDVZ2HVTD3OXKS";
// Same shape/length as VALID_BENEFICIARY but with the last character flipped, so it fails
// checksum validation despite matching a naive `^G[A-Z0-9]{55}$` regex.
const BAD_CHECKSUM_BENEFICIARY = "GCJIQPIC4TD33PSVHU42IOJS4FVPBBAQHWWOWHUDDMQDVZ2HVTD3OXKA";

function renderForm() {
  return render(
    <WalletContext.Provider
      value={
        {
          address: "GBX...",
          isConnected: true,
          connect: vi.fn(),
          disconnect: vi.fn(),
          isWrongNetwork: false,
          walletNetwork: "TESTNET",
        } as any
      }
    >
      <CreateCampaignForm />
    </WalletContext.Provider>,
  );
}

async function openForm() {
  fireEvent.click(screen.getByRole("button", { name: /Start a Campaign/i }));
  await screen.findByRole("dialog");
}

function fillValidForm() {
  fireEvent.change(screen.getByPlaceholderText(/Flood Relief 2024/i), {
    target: { value: "Flood Relief 2024" },
  });
  fireEvent.change(screen.getByPlaceholderText(/Provide a detailed description/i), {
    target: { value: "A description that is long enough." },
  });
  fireEvent.change(screen.getByPlaceholderText("G..."), {
    target: { value: VALID_BENEFICIARY },
  });
  fireEvent.change(screen.getByPlaceholderText("1000"), { target: { value: "500" } });
}

/** Walks the wizard from Details through Funding to the Review step, where submit lives. */
async function goToReviewStep() {
  fireEvent.click(screen.getByRole("button", { name: /Continue/i }));
  await screen.findByText(/Step 2 of 3/i);
  fireEvent.click(screen.getByRole("button", { name: /Continue/i }));
  await screen.findByText(/Step 3 of 3/i);
}

/** Clicking Continue on an invalid step must leave the wizard where it is. */
async function expectStuckOnStep(n: number) {
  fireEvent.click(screen.getByRole("button", { name: /Continue/i }));
  await waitFor(() =>
    expect(screen.getByText(new RegExp(`Step ${n} of 3`, "i"))).toBeInTheDocument(),
  );
  expect(screen.queryByRole("button", { name: /Launch Campaign/i })).not.toBeInTheDocument();
}

describe("CreateCampaignForm", () => {
  beforeEach(() => {
    sessionStorage.clear();
    pushMock.mockClear();
    createCampaignState.mutateAsync = vi.fn().mockResolvedValue({ hash: "abcd", campaignId: 1n });
    createCampaignState.isPending = false;
    resolvedNameState.data = null;
    resolvedNameState.isFetching = false;
  });

  it("should have no accessibility violations in trigger state", async () => {
    const { container } = renderForm();
    const results = await axe(container);
    expect(results).toHaveNoViolations();
  });

  it("should have no accessibility violations in open state", async () => {
    renderForm();
    await openForm();

    const dialog = screen.getByRole("dialog");
    const results = await axe(dialog);
    expect(results).toHaveNoViolations();
  });

  describe("field validation", () => {
    it("rejects a title shorter than 5 characters", async () => {
      renderForm();
      await openForm();

      const title = screen.getByPlaceholderText(/Flood Relief 2024/i);
      fireEvent.change(title, { target: { value: "Ab" } });
      fireEvent.blur(title);

      expect(await screen.findByText(/Title must be at least 5 characters/i)).toBeInTheDocument();
      await expectStuckOnStep(1);
    });

    it("rejects a description shorter than 10 characters", async () => {
      renderForm();
      await openForm();

      const description = screen.getByPlaceholderText(/Provide a detailed description/i);
      fireEvent.change(description, { target: { value: "too short" } });
      fireEvent.blur(description);

      expect(
        await screen.findByText(/Description must be at least 10 characters/i),
      ).toBeInTheDocument();
    });

    it("rejects a target amount below the contract minimum", async () => {
      renderForm();
      await openForm();

      const target = screen.getByPlaceholderText("1000");
      fireEvent.change(target, { target: { value: "0" } });
      fireEvent.blur(target);

      expect(
        await screen.findByText(/Target must be at least 1\.0 \(the contract's minimum\)/i),
      ).toBeInTheDocument();
    });

    it("rejects a negative target amount", async () => {
      renderForm();
      await openForm();

      const target = screen.getByPlaceholderText("1000");
      fireEvent.change(target, { target: { value: "-50" } });
      fireEvent.blur(target);

      expect(
        await screen.findByText(/Target must be at least 1\.0 \(the contract's minimum\)/i),
      ).toBeInTheDocument();
    });

    it("rejects an invalid beneficiary address", async () => {
      renderForm();
      await openForm();

      const beneficiary = screen.getByPlaceholderText("G...");
      fireEvent.change(beneficiary, { target: { value: "not-a-stellar-address" } });
      fireEvent.blur(beneficiary);

      expect(await screen.findByText(/Invalid Stellar address/i)).toBeInTheDocument();
    });

    it("rejects a well-formed address with an invalid checksum", async () => {
      renderForm();
      await openForm();

      const beneficiary = screen.getByPlaceholderText("G...");
      fireEvent.change(beneficiary, { target: { value: BAD_CHECKSUM_BENEFICIARY } });
      fireEvent.blur(beneficiary);

      expect(await screen.findByText(/Invalid Stellar address/i)).toBeInTheDocument();
    });

    it("blocks progression past the funding step when the beneficiary is invalid", async () => {
      renderForm();
      await openForm();

      // Step 1: fill in the minimum required fields and advance.
      fireEvent.change(screen.getByPlaceholderText(/Flood Relief 2024/i), {
        target: { value: "Flood Relief 2024" },
      });
      fireEvent.change(screen.getByPlaceholderText(/Provide a detailed description/i), {
        target: { value: "A description that is long enough." },
      });
      fireEvent.click(screen.getByRole("button", { name: /Continue/i }));

      // Step 2: valid target amount, but an invalid-checksum beneficiary.
      await screen.findByText(/Step 2 of 3/i);
      fireEvent.change(screen.getByPlaceholderText("G..."), {
        target: { value: BAD_CHECKSUM_BENEFICIARY },
      });
      fireEvent.change(screen.getByPlaceholderText("1000"), { target: { value: "500" } });
      fireEvent.click(screen.getByRole("button", { name: /Continue/i }));

      // Still stuck on step 2 — the review/submit step is never reached.
      expect(await screen.findByText(/Invalid Stellar address/i)).toBeInTheDocument();
      expect(screen.getByText(/Step 2 of 3/i)).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: /Launch Campaign/i })).not.toBeInTheDocument();
    });

    it("shows a resolved name for a valid beneficiary address once resolution completes", async () => {
      resolvedNameState.data = "relief.stellar.org";
      renderForm();
      await openForm();

      const beneficiary = screen.getByPlaceholderText("G...");
      fireEvent.change(beneficiary, { target: { value: VALID_BENEFICIARY } });

      expect(
        await screen.findByText("Resolved: relief.stellar.org", {}, { timeout: 1000 }),
      ).toBeInTheDocument();
    });

    it("shows no resolved-name hint for a valid address that has no directory match", async () => {
      resolvedNameState.data = null;
      renderForm();
      await openForm();

      const beneficiary = screen.getByPlaceholderText("G...");
      fireEvent.change(beneficiary, { target: { value: VALID_BENEFICIARY } });
      fireEvent.blur(beneficiary);

      await waitFor(() => expect(screen.queryByText(/^Resolved:/)).not.toBeInTheDocument(), {
        timeout: 1000,
      });
    });

    it("rejects a deadline duration of 0 days", async () => {
      renderForm();
      await openForm();

      const deadline = screen.getByLabelText(/Duration \(Days\)/i);
      fireEvent.change(deadline, { target: { value: "0" } });
      fireEvent.blur(deadline);

      expect(
        await screen.findByText(/Deadline must be between 1 and 365 days/i),
      ).toBeInTheDocument();
    });

    it("updates character counter in real time, applies warning style near cap, and disables submit when over 500 characters", async () => {
      renderForm();
      await openForm();

      const description = screen.getByPlaceholderText(/Provide a detailed description/i);

      // Real-time counter update
      fireEvent.change(description, { target: { value: "Short description" } });
      expect(screen.getByText("17 / 500 characters")).toBeInTheDocument();

      // Warning style near cap (remaining < 20, e.g. 485 characters)
      const warningText = "A".repeat(485);
      fireEvent.change(description, { target: { value: warningText } });
      const counterEl = screen.getByText("485 / 500 characters");
      expect(counterEl).toBeInTheDocument();
      expect(counterEl.className).toContain("text-amber-600");

      // Over limit (e.g. 505 characters)
      const overLimitText = "A".repeat(505);
      fireEvent.change(description, { target: { value: overLimitText } });
      const overLimitCounter = screen.getByText("505 / 500 characters");
      expect(overLimitCounter).toBeInTheDocument();
      expect(overLimitCounter.className).toContain("text-destructive");
      await expectStuckOnStep(1);
    });

    it("rejects a deadline duration beyond the 365-day maximum", async () => {
      renderForm();
      await openForm();

      const deadline = screen.getByLabelText(/Duration \(Days\)/i);
      fireEvent.change(deadline, { target: { value: "400" } });
      fireEvent.blur(deadline);

      expect(
        await screen.findByText(/Deadline must be between 1 and 365 days/i),
      ).toBeInTheDocument();
    });
  });

  describe("multiple beneficiaries", () => {
    const SECOND_BENEFICIARY = "GA7QYNF7SOWQ3GLR2BGMZEHXAVIRZA4KVWLTJJFC7MGXUA74P7UJVSGZ";

    async function addSecondBeneficiary(primaryShare: string, secondShare: string) {
      fireEvent.click(screen.getByRole("button", { name: /Add beneficiary/i }));
      fireEvent.change(await screen.findByLabelText(/Beneficiary 1 Share/i), {
        target: { value: primaryShare },
      });
      fireEvent.change(screen.getByPlaceholderText("G... (beneficiary 2)"), {
        target: { value: SECOND_BENEFICIARY },
      });
      fireEvent.change(screen.getByLabelText(/^Share \(%\)$/i), {
        target: { value: secondShare },
      });
    }

    it("blocks the funding step with a clear message when shares don't total 100%", async () => {
      renderForm();
      await openForm();
      fillValidForm();
      fireEvent.click(screen.getByRole("button", { name: /Continue/i }));
      await screen.findByText(/Step 2 of 3/i);

      await addSecondBeneficiary("60", "30");

      expect(
        await screen.findByText(/Beneficiary shares must add up to exactly 100%\. Currently 90%/i),
      ).toBeInTheDocument();
      await expectStuckOnStep(2);
    });

    it("rejects listing the same address twice", async () => {
      renderForm();
      await openForm();
      fillValidForm();
      fireEvent.click(screen.getByRole("button", { name: /Add beneficiary/i }));
      const second = screen.getByPlaceholderText("G... (beneficiary 2)");
      fireEvent.change(second, { target: { value: VALID_BENEFICIARY } });
      fireEvent.blur(second);

      expect(await screen.findByText(/This beneficiary is already listed/i)).toBeInTheDocument();
    });

    it("submits the split as basis-point shares", async () => {
      createCampaignState.mutateAsync = vi.fn().mockResolvedValue({ campaignId: "1" });
      renderForm();
      await openForm();
      fillValidForm();
      fireEvent.click(screen.getByRole("button", { name: /Continue/i }));
      await screen.findByText(/Step 2 of 3/i);
      await addSecondBeneficiary("62.5", "37.5");
      fireEvent.click(screen.getByRole("button", { name: /Continue/i }));
      await screen.findByText(/Step 3 of 3/i);

      expect(screen.getByText("62.5%")).toBeInTheDocument();
      expect(screen.getByText("37.5%")).toBeInTheDocument();

      const submitBtn = screen.getByRole("button", { name: /Launch Campaign/i });
      await waitFor(() => expect(submitBtn).toBeEnabled());
      fireEvent.click(submitBtn);

      await waitFor(() => {
        expect(createCampaignState.mutateAsync).toHaveBeenCalledWith(
          expect.objectContaining({
            beneficiary: VALID_BENEFICIARY,
            beneficiaries: [
              { address: VALID_BENEFICIARY, share: 6250 },
              { address: SECOND_BENEFICIARY, share: 3750 },
            ],
          }),
        );
      });
    });

    it("gives a lone beneficiary the full 100% share", async () => {
      createCampaignState.mutateAsync = vi.fn().mockResolvedValue({ campaignId: "1" });
      renderForm();
      await openForm();
      fillValidForm();
      await goToReviewStep();
      const submitBtn = screen.getByRole("button", { name: /Launch Campaign/i });
      await waitFor(() => expect(submitBtn).toBeEnabled());
      fireEvent.click(submitBtn);

      await waitFor(() => {
        expect(createCampaignState.mutateAsync).toHaveBeenCalledWith(
          expect.objectContaining({
            beneficiaries: [{ address: VALID_BENEFICIARY, share: 10000 }],
          }),
        );
      });
    });
  });

  describe("maximum per donor", () => {
    it("passes the cap through and shows it on the review step", async () => {
      createCampaignState.mutateAsync = vi.fn().mockResolvedValue({ campaignId: "1" });
      renderForm();
      await openForm();
      fillValidForm();
      fireEvent.change(screen.getByLabelText(/Maximum per donor/i), { target: { value: "25" } });
      await goToReviewStep();

      expect(screen.getByText(/^25 /)).toBeInTheDocument();
      const submitBtn = screen.getByRole("button", { name: /Launch Campaign/i });
      await waitFor(() => expect(submitBtn).toBeEnabled());
      fireEvent.click(submitBtn);

      await waitFor(() => {
        expect(createCampaignState.mutateAsync).toHaveBeenCalledWith(
          expect.objectContaining({ maxPerDonor: "25" }),
        );
      });
    });

    it("sends no cap when the field is left empty", async () => {
      createCampaignState.mutateAsync = vi.fn().mockResolvedValue({ campaignId: "1" });
      renderForm();
      await openForm();
      fillValidForm();
      await goToReviewStep();

      expect(screen.getByText("No cap")).toBeInTheDocument();
      const submitBtn = screen.getByRole("button", { name: /Launch Campaign/i });
      await waitFor(() => expect(submitBtn).toBeEnabled());
      fireEvent.click(submitBtn);

      await waitFor(() => {
        expect(createCampaignState.mutateAsync).toHaveBeenCalledWith(
          expect.objectContaining({ maxPerDonor: null }),
        );
      });
    });

    it("rejects a non-positive cap", async () => {
      renderForm();
      await openForm();
      const cap = screen.getByLabelText(/Maximum per donor/i);
      fireEvent.change(cap, { target: { value: "0" } });
      fireEvent.blur(cap);

      expect(
        await screen.findByText(/Maximum per donor must be a positive amount/i),
      ).toBeInTheDocument();
    });
  });

  describe("submission", () => {
    it("calls the contract create_campaign method with the form values on valid submission", async () => {
      renderForm();
      await openForm();
      fillValidForm();
      await goToReviewStep();

      const submitBtn = await screen.findByRole("button", { name: /Launch Campaign/i });
      await waitFor(() => expect(submitBtn).toBeEnabled());
      fireEvent.click(submitBtn);

      await waitFor(() => {
        expect(createCampaignState.mutateAsync).toHaveBeenCalledWith(
          expect.objectContaining({
            title: "Flood Relief 2024",
            description: "A description that is long enough.",
            beneficiary: VALID_BENEFICIARY,
            targetAmount: "500",
          }),
        );
      });
    });

    it("redirects to the created campaign when the mutation returns a campaignId", async () => {
      createCampaignState.mutateAsync = vi
        .fn()
        .mockResolvedValue({ hash: "abcd", campaignId: 42n });

      renderForm();
      await openForm();
      fillValidForm();
      await goToReviewStep();

      const submitBtn = await screen.findByRole("button", { name: /Launch Campaign/i });
      await waitFor(() => expect(submitBtn).toBeEnabled());
      fireEvent.click(submitBtn);

      await waitFor(() => {
        expect(pushMock).toHaveBeenCalledWith("/campaign/42");
      });
    });

    it("routes to /profile instead of campaign 1 when the mutation returns no campaignId", async () => {
      createCampaignState.mutateAsync = vi.fn().mockResolvedValue({ hash: "abcd" });

      renderForm();
      await openForm();
      fillValidForm();
      await goToReviewStep();

      const submitBtn = await screen.findByRole("button", { name: /Launch Campaign/i });
      await waitFor(() => expect(submitBtn).toBeEnabled());
      fireEvent.click(submitBtn);

      await waitFor(() => {
        expect(pushMock).toHaveBeenCalledWith("/profile");
      });
      expect(pushMock).not.toHaveBeenCalledWith("/campaign/1");
    });

    it("shows the loading state on the submit button while the mutation is pending", async () => {
      createCampaignState.isPending = true;

      render(
        <WalletContext.Provider
          value={
            {
              address: "GBX...",
              isConnected: true,
              connect: vi.fn(),
              disconnect: vi.fn(),
              isWrongNetwork: false,
              walletNetwork: "TESTNET",
            } as any
          }
        >
          <CreateCampaignForm inline />
        </WalletContext.Provider>,
      );
      fillValidForm();
      await goToReviewStep();

      expect(await screen.findByRole("button", { name: /Creating\.\.\./i })).toBeDisabled();
    });

    it("does not reach the submit step until the required fields are valid", async () => {
      renderForm();
      await openForm();

      await expectStuckOnStep(1);
    });
  });
});

describe("CreateCampaignForm — cover image upload accessibility", () => {
  beforeEach(() => {
    sessionStorage.clear();
    createCampaignState.mutateAsync = vi.fn().mockResolvedValue({ campaignId: "1" });
    createCampaignState.isPending = false;
    resolvedNameState.data = null;
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("announces an oversize-image error with role=alert and links it to the file input", async () => {
    renderForm();
    await openForm();

    const input = screen.getByLabelText(/Campaign Cover Image/i) as HTMLInputElement;
    const big = new File([new Uint8Array(5 * 1024 * 1024 + 1)], "big.png", { type: "image/png" });
    fireEvent.change(input, { target: { files: [big] } });

    const error = await screen.findByText("Image must be 5MB or less.");
    expect(error).toHaveAttribute("role", "alert");
    const errorId = error.id;
    expect(errorId).toBeTruthy();
    expect(input.getAttribute("aria-describedby")?.split(" ")).toContain(errorId);
  });

  it("announces upload start and completion through one polite live region and labels the URI", async () => {
    let xhr!: {
      onload: () => void;
      status: number;
      responseText: string;
      upload: { onprogress: (e: unknown) => void };
    };
    class FakeXHR {
      status = 200;
      responseText = JSON.stringify({ metadata_uri: "ipfs://bafyexample" });
      upload = { onprogress: (_e: unknown) => {} };
      onload = () => {};
      onerror = () => {};
      open() {}
      send() {
        xhr = this as unknown as typeof xhr;
      }
    }
    vi.stubGlobal("XMLHttpRequest", FakeXHR);

    renderForm();
    await openForm();

    const input = screen.getByLabelText(/Campaign Cover Image/i) as HTMLInputElement;
    const file = new File(["x"], "cover.png", { type: "image/png" });
    fireEvent.change(input, { target: { files: [file] } });

    const liveRegion = await screen.findByText("Uploading image");
    expect(liveRegion).toHaveAttribute("aria-live", "polite");

    // Progress ticks must not touch the live region text.
    xhr.upload.onprogress({ lengthComputable: true, loaded: 50, total: 100 });
    expect(liveRegion).toHaveTextContent("Uploading image");

    xhr.onload();
    await waitFor(() => expect(liveRegion).toHaveTextContent("Image uploaded"));
    expect(screen.getByText(/Uploaded to: ipfs:\/\/bafyexample/)).toBeInTheDocument();
    expect(screen.queryByText(/^CID:/)).not.toBeInTheDocument();
    // The URI's character counter no longer announces on every change. Scope the
    // query to the URI row: the title field has its own N/50 counter.
    const uriRow = screen.getByText(/Uploaded to: ipfs:\/\/bafyexample/).parentElement!;
    const counter = within(uriRow).getByText(/^\d+\/\d+$/);
    expect(counter).not.toHaveAttribute("aria-live");
  });
});

describe("CreateCampaignForm — sessionStorage guard", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("opens the dialog and accepts input when sessionStorage.getItem is blocked", async () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("Storage is blocked");
    });

    renderForm();
    await openForm();

    const title = screen.getByPlaceholderText(/Flood Relief 2024/i);
    fireEvent.change(title, { target: { value: "Flood Relief 2024" } });
    expect(title).toHaveValue("Flood Relief 2024");
  });

  it("keeps accepting input when sessionStorage.setItem is blocked", async () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("Storage is blocked");
    });

    renderForm();
    await openForm();

    const title = screen.getByPlaceholderText(/Flood Relief 2024/i);
    fireEvent.change(title, { target: { value: "Flood Relief 2024" } });
    expect(title).toHaveValue("Flood Relief 2024");
  });
});

describe("CreateCampaignForm — live preview accessibility", () => {
  it("resolves getByLabelText(/Campaign Title/i) to a single element while the dialog is open", async () => {
    renderForm();
    await openForm();

    // With an empty title, buildPreviewCampaign falls back to "Campaign Title",
    // which the live preview's Progress bar would also expose via
    // aria-label="Fundraising progress for Campaign Title" if it weren't hidden
    // from assistive technology. Only the real title input should match.
    expect(screen.getAllByLabelText(/Campaign Title/i)).toHaveLength(1);
  });

  it("hides the live preview card from assistive technology with inert and aria-hidden", async () => {
    const { baseElement } = renderForm();
    await openForm();

    // The dialog is portalled to document.body, outside the render container.
    const hiddenPreview = baseElement.querySelector('[inert][aria-hidden="true"]');
    expect(hiddenPreview).toBeInTheDocument();
    expect(hiddenPreview?.querySelector('[role="progressbar"]')).not.toBeNull();
  });
});

describe("CreateCampaignForm — focus follows the wizard", () => {
  beforeEach(() => {
    sessionStorage.clear();
    resolvedNameState.data = null;
    resolvedNameState.isFetching = false;
  });

  it("gives each step a focusable heading", async () => {
    renderForm();
    await openForm();

    const heading = screen.getByRole("heading", { name: "Step 1 of 3: Details" });
    expect(heading).toHaveAttribute("tabindex", "-1");
  });

  it("moves focus to the new step's heading after Continue and Back", async () => {
    renderForm();
    await openForm();
    fillValidForm();

    fireEvent.click(screen.getByRole("button", { name: /Continue/i }));
    const funding = await screen.findByRole("heading", { name: "Step 2 of 3: Funding" });
    await waitFor(() => expect(document.activeElement).toBe(funding));

    fireEvent.click(screen.getByRole("button", { name: /Continue/i }));
    const review = await screen.findByRole("heading", { name: "Step 3 of 3: Review" });
    // The Continue button is replaced by Launch Campaign here; focus must not fall to the body.
    await waitFor(() => expect(document.activeElement).toBe(review));
    expect(document.activeElement).not.toBe(document.body);

    fireEvent.click(screen.getByRole("button", { name: /Back/i }));
    const fundingAgain = await screen.findByRole("heading", { name: "Step 2 of 3: Funding" });
    await waitFor(() => expect(document.activeElement).toBe(fundingAgain));
  });

  it("does not move focus when the form first opens", async () => {
    renderForm();
    await openForm();

    expect(document.activeElement).not.toBe(
      screen.getByRole("heading", { name: "Step 1 of 3: Details" }),
    );
  });

  it("focuses the first invalid field when Continue is blocked", async () => {
    renderForm();
    await openForm();

    fireEvent.click(screen.getByRole("button", { name: /Continue/i }));

    const title = screen.getByPlaceholderText(/Flood Relief 2024/i);
    await waitFor(() => expect(document.activeElement).toBe(title));
    expect(screen.getByRole("heading", { name: "Step 1 of 3: Details" })).toBeInTheDocument();
  });

  it("focuses the first invalid funding field when Continue is blocked on step 2", async () => {
    renderForm();
    await openForm();
    fireEvent.change(screen.getByPlaceholderText(/Flood Relief 2024/i), {
      target: { value: "Flood Relief 2024" },
    });
    fireEvent.change(screen.getByPlaceholderText(/Provide a detailed description/i), {
      target: { value: "A description that is long enough." },
    });
    fireEvent.click(screen.getByRole("button", { name: /Continue/i }));
    await screen.findByRole("heading", { name: "Step 2 of 3: Funding" });

    fireEvent.click(screen.getByRole("button", { name: /Continue/i }));

    await waitFor(() => expect(document.activeElement).toBe(screen.getByPlaceholderText("G...")));
  });

  it("focuses the first beneficiary share when the split does not total 100%", async () => {
    renderForm();
    await openForm();
    fillValidForm();
    fireEvent.click(screen.getByRole("button", { name: /Continue/i }));
    await screen.findByRole("heading", { name: "Step 2 of 3: Funding" });

    fireEvent.click(screen.getByRole("button", { name: /Add beneficiary/i }));
    const primaryShare = await screen.findByLabelText(/Beneficiary 1 Share/i);
    fireEvent.change(primaryShare, { target: { value: "60" } });
    fireEvent.change(screen.getByPlaceholderText("G... (beneficiary 2)"), {
      target: { value: "GA7QYNF7SOWQ3GLR2BGMZEHXAVIRZA4KVWLTJJFC7MGXUA74P7UJVSGZ" },
    });
    fireEvent.change(screen.getByLabelText(/^Share \(%\)$/i), { target: { value: "30" } });

    fireEvent.click(screen.getByRole("button", { name: /Continue/i }));

    await waitFor(() => expect(document.activeElement).toBe(primaryShare));
    expect(screen.getByRole("heading", { name: "Step 2 of 3: Funding" })).toBeInTheDocument();
  });
});

describe("CreateCampaignForm — character counters", () => {
  beforeEach(() => sessionStorage.clear());

  it("describes the title and description inputs with their counters, without live regions", async () => {
    renderForm();
    await openForm();

    const title = screen.getByPlaceholderText(/Flood Relief 2024/i);
    fireEvent.change(title, { target: { value: "Flood" } });
    const titleCounter = screen.getByText(/^5\/\d+$/);
    expect(titleCounter).not.toHaveAttribute("aria-live");
    expect(title.getAttribute("aria-describedby")?.split(" ")).toContain(titleCounter.id);

    const description = screen.getByPlaceholderText(/Provide a detailed description/i);
    fireEvent.change(description, { target: { value: "Hello" } });
    const descriptionCounter = screen.getByText(/^5 \/ \d+ characters$/);
    expect(descriptionCounter).not.toHaveAttribute("aria-live");
    expect(description.getAttribute("aria-describedby")?.split(" ")).toContain(
      descriptionCounter.id,
    );
  });
});
