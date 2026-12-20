# StellarGive Contract API

This document describes the [`stellar-give`](../contracts/stellar-give/src/lib.rs) Soroban contract public API, error variants, storage layout, and example payloads for integrators.

## Overview

The contract exposes 23 public methods, including campaign creation and browsing, donations and claims, refund and whitelist operations, updates, administrative controls, and read helpers.

Methods that require a signature call `Address::require_auth()`. A missing or
invalid signature is a Soroban host authorization failure, not a
`ContractError::Unauthorized`. `claim_funds` returns `Unauthorized` only when
an authenticated caller is neither the campaign creator nor a beneficiary.

## Method Reference

### initialize

```rust
pub fn initialize(env: Env, admin: Address) -> Result<(), ContractError>
```

Arguments

- `env` - Contract environment.
- `admin` - Platform administrator address. Receives the platform fee portion (1%) of payouts. Also set as the initial upgrade `owner`.

Authorization

- `admin` must authenticate the call via `admin.require_auth()`.

Emitted events

- None.

Returns

- `Ok(())` on success.

Errors

- `AlreadyInitialized` if admin is already set in persistent storage.

An unauthenticated `admin` is rejected by Soroban host authorization.

Example illustrative invocation (not executed):

```json
{
  "method": "initialize",
  "params": [
    "GA7QYNF7SOWQ3GLR2BGMZEHXAVIRZA4KVWLTJJFC7MGXUA74P7UJVSGZ"
  ]
}
```

### pause

```rust
pub fn pause(env: Env) -> Result<(), ContractError>
```

Arguments

- `env` - Contract environment.

Authorization

- Platform administrator (`admin`) must authenticate the call via `admin.require_auth()`.

Emitted events

- Emits `(symbol_short!("paused"),)` carrying `PausedEvent { admin }`.

Returns

- `Ok(())` on success.

Errors

- `NotInitialized` if the platform administrator is not set.

An unauthenticated administrator is rejected by Soroban host authorization.

Example illustrative invocation (not executed):

```json
{
  "method": "pause",
  "params": []
}
```

### unpause

```rust
pub fn unpause(env: Env) -> Result<(), ContractError>
```

Arguments

- `env` - Contract environment.

Authorization

- Platform administrator (`admin`) must authenticate the call via `admin.require_auth()`.

Emitted events

- Emits `(symbol_short!("unpaused"),)` carrying `UnpausedEvent { admin }`.

Returns

- `Ok(())` on success.

Errors

- `NotInitialized` if the platform administrator is not set.

An unauthenticated administrator is rejected by Soroban host authorization.

Example illustrative invocation (not executed):

```json
{
  "method": "unpause",
  "params": []
}
```

### create_campaign

```rust
pub fn create_campaign(
    env: Env,
    creator: Address,
    beneficiaries: Vec<(Address, u32)>,
    title: String,
    description: String,
    metadata_uri: String,
    category: Symbol,
    target_amount: i128,
    deadline: u64,
    accepted_token: Address,
    max_per_donor: Option<i128>,
) -> Result<u64, ContractError>
```

Arguments

- `env` - Contract environment.
- `creator` - Authorized address creating the campaign. Must call `require_auth()`.
- `beneficiaries` - Vector of `(Address, u32)` share recipients. Must contain at least one entry and sum to `10_000` basis points.
- `title` - Campaign title. Must be non-empty and at most `MAX_TITLE_LEN` (50 characters).
- `description` - Optional campaign description text. At most `MAX_DESCRIPTION_LENGTH` (500 characters); Soroban `String` length is measured in bytes.
- `metadata_uri` - Campaign metadata URI. At most `MAX_METADATA_URI_LEN` (256 characters) and must begin with `https://` or `ipfs://`.
- `category` - Browsing category Symbol. Must be one of `medical`, `food`, `shelter`, `education`, `relief`, or `other`.
- `target_amount` - Funding goal in stroops. Must be at least `MIN_TARGET` (10,000,000 stroops).
- `deadline` - Unix timestamp after which donations are no longer accepted. It must be strictly future and at most `MAX_DURATION` (31,536,000 seconds / one year) from the ledger timestamp.
- `accepted_token` - Address of a Soroban token contract that implements the token interface.
- `max_per_donor` - Optional maximum total contribution per donor, in stroops. `None` means no donor cap.

> [!WARNING]
> **No ownership verification:** The contract checks only that the metadata URI
> is at most 256 characters and starts with `https://` or `ipfs://`; it does not
> verify ownership of the linked resource.

Authorization

- `creator` must authenticate the call via `creator.require_auth()`. A missing
  or invalid signature is rejected by Soroban host authorization.

Emitted events

- Emits `(symbol_short!("created"),)` carrying `CreatedEvent { id, creator, target_amount }`.

Returns

- `Ok(campaign_id)` on success.

Errors

- `ContractPaused` while the contract is paused.
- `EmptyTitle` if the title is empty.
- `DescriptionTooLong` if the description exceeds 500 characters.
- `InvalidTitle` if the title exceeds 50 characters.
- `TargetTooLow` if `target_amount` is below 10,000,000 stroops.
- `MetadataUriTooLong` if the metadata URI exceeds 256 characters.
- `InvalidCategory` if `category` is not one of the six allowed symbols.
- `InvalidAmount` if `max_per_donor` is below `MIN_DONATION` or checked ID
  arithmetic overflows.
- `InvalidMetadataUri` if the metadata URI is neither `https://` nor `ipfs://`.
- `InvalidDeadline` if the deadline is not strictly in the future.
- `InvalidDuration` if the deadline is more than one year away.
- `InvalidToken` if the accepted token contract is not compatible.
- `LimitExceeded` if the creator already has 10 campaigns or the beneficiary
  limit is exceeded.
- `NotInitialized` if the platform administrator is not set.
- `CreationFeeTransferFailed` if the 100,000-stroop creation fee cannot be transferred.
- `InvalidShares` if beneficiaries are empty or shares do not sum to `10_000`.
- `InvalidBeneficiary` if the contract address is included as a beneficiary.
- `ArithmeticError` if updating the creator's campaign count overflows.

An unauthenticated `creator` is rejected by Soroban host authorization.

Example illustrative invocation (not executed):

```json
{
  "method": "create_campaign",
  "params": [
    "GC...CREATOR_ADDRESS...",
    [["GB...BENEFICIARY_ADDRESS...", 10000]],
    "My Campaign",
    "Funds essential community support.",
    "ipfs://bafy-example",
    "medical",
    "100000000",
    1717000000,
    "GC...TOKEN_CONTRACT_ADDRESS...",
    null
  ]
}
```

### donate

```rust
pub fn donate(
    env: Env,
    donor: Address,
    campaign_id: u64,
    amount: i128,
    is_anonymous: bool,
    comment: Option<String>,
) -> Result<(), ContractError>
```

Arguments

- `env` - Contract environment.
- `donor` - Authorized donor address. Must call `require_auth()`.
- `campaign_id` - ID of the campaign to donate to.
- `amount` - Donation amount in stroops.
- `is_anonymous` - If `true`, masks the donor address in emitted events and top donor listings with the zero address (`GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF`).
- `comment` - Optional donation comment. Maximum `MAX_COMMENT_LEN` (250 characters).

> [!NOTE]
> **Privacy Trade-offs:** On-chain ledger transfers remain public. The underlying token contract still records a transfer originating from the donor's address. `is_anonymous` only masks application-level events and dashboard displays.

Authorization

- `donor` must authenticate the call via `donor.require_auth()`. A missing or
  invalid signature is rejected by Soroban host authorization.

Emitted events

- Emits `(symbol_short!("donation"), symbol_short!("received"))` carrying `DonationEvent`.
  `DonationEvent.total_raised` is the cumulative amount raised by the campaign immediately after this donation, in stroops, before any settlement or auto-claim resets the stored balance.
- If the donation causes `raised_amount >= target_amount` for the first time, additionally emits `(Symbol::new(env, "goal_reached"),)` carrying `GoalReachedEvent` followed by `(Symbol::new(env, "autoclaimed"),)` carrying `AutoClaimedEvent`.

Returns

- `Ok(())` on success.

Errors

- `ContractPaused` while the contract is paused.
- `InvalidAmount` if `amount` is below `MIN_DONATION`.
- `CommentTooLong` if a comment exceeds `MAX_COMMENT_LEN` (250 characters).
- `ReentrancyDetected` if the reentrancy lock is already held.
- `CampaignNotFound` if the campaign ID does not exist.
- `CampaignNotActive` if the campaign is not currently active.
- `NotWhitelisted` if the donor is not on a private campaign's whitelist.
- `ArithmeticError` if donor or campaign accounting overflows.
- `ExceedsDonorCap` if the total donation would exceed `max_per_donor`.
- `TokenTransferFailed` if the token transfer from donor to contract fails.
- `NotInitialized` if the platform administrator is missing when a donation
  triggers automatic settlement.
- `InvalidAmount` if payout arithmetic overflows during automatic settlement.
- `InvalidBeneficiary` if a beneficiary payout entry is missing during
  automatic settlement.

Example illustrative invocation (not executed):

```json
{
  "method": "donate",
  "params": [
    "GD...DONOR_ADDRESS...",
    1,
    "1000000",
    false,
    null
  ]
}
```

### cancel_campaign

```rust
pub fn cancel_campaign(env: Env, id: u64) -> Result<(), ContractError>
```

Arguments

- `env` - Contract environment.
- `id` - Campaign ID to cancel.

Authorization

- Campaign `creator` must authenticate the call via
  `campaign.creator.require_auth()`. A missing or invalid signature is rejected
  by Soroban host authorization.

Emitted events

- Emits `(symbol_short!("cancel"),)` carrying `CancelledEvent { id, creator }`.

Returns

- `Ok(())` on success.

Errors

- `ContractPaused` while the contract is paused.
- `CampaignNotFound` if the campaign ID does not exist.
- `CampaignNotActive` if the campaign derived status is not `Active`.

An unauthenticated campaign creator is rejected by Soroban host authorization.

Example illustrative invocation (not executed):

```json
{
  "method": "cancel_campaign",
  "params": [1]
}
```

### claim_refund

```rust
pub fn claim_refund(env: Env, donor: Address, campaign_id: u64) -> Result<i128, ContractError>
```

Arguments

- `env` - Contract environment.
- `donor` - Address reclaiming its contribution.
- `campaign_id` - ID of the cancelled campaign.

Authorization

- `donor` must authenticate the call via `donor.require_auth()`. A missing or
  invalid signature is rejected by Soroban host authorization.

Emitted events

- Emits `(symbol_short!("refund"), campaign_id)` carrying `RefundEvent { campaign_id, donor, amount }`.

Returns

- `Ok(amount)` where `amount` is the refunded amount in stroops (`i128`).

Errors

- `CampaignNotFound` if the campaign ID does not exist.
- `CampaignNotCancelled` if the campaign status is not `Cancelled`.
- `NothingToRefund` if the donor has no recorded contribution remaining.
- `ReentrancyDetected` if the reentrancy lock is already held.
- `ArithmeticError` if campaign raised_amount arithmetic underflows.
- `RefundTransferFailed` if the token transfer to the donor fails.

An unauthenticated `donor` is rejected by Soroban host authorization.

Example illustrative invocation (not executed):

```json
{
  "method": "claim_refund",
  "params": [
    "GD...DONOR_ADDRESS...",
    1
  ]
}
```

### claim_funds

```rust
pub fn claim_funds(
    env: Env,
    beneficiary: Address,
    campaign_id: u64,
) -> Result<i128, ContractError>
```

Arguments

- `env` - Contract environment.
- `beneficiary` - Authorized beneficiary or campaign creator requesting the payout. Must call `require_auth()`.
- `campaign_id` - Campaign ID to claim.

Authorization

- `beneficiary` must call `require_auth()`. A missing or invalid signature is
  rejected by Soroban host authorization. The authenticated caller must be
  either the campaign creator or one of the configured beneficiaries.

Emitted events

- Emits `(symbol_short!("funds"), symbol_short!("claimed"))` carrying `(campaign.id, beneficiary, amount, campaign.accepted_token)`.
- Emits `(symbol_short!("claimed"), campaign.id)` carrying `ClaimedEvent { campaign_id, amount, beneficiary }`.

Returns

- `Ok(total)` where `total` is the amount distributed in stroops (`i128`).

Errors

- `ContractPaused` while the contract is paused.
- `CampaignNotFound` if the campaign ID does not exist.
- `AlreadyClaimed` if funds have already been claimed.
- `ClaimNotAllowed` if the campaign is cancelled or still active.
- `Unauthorized` if the authenticated caller is neither the campaign creator nor a beneficiary.
- `NothingToClaim` if there is no raised amount to distribute.
- `ReentrancyDetected` if the reentrancy lock is already held.
- `NotInitialized` if the platform administrator is missing.
- `InvalidAmount` if fee or payout arithmetic overflows.
- `InvalidBeneficiary` if a beneficiary payout entry is missing.

Payouts use the token client's panicking `transfer`, not `try_transfer`. A
failed payout traps and does not return `TokenTransferFailed`.

Example illustrative invocation (not executed):

```json
{
  "method": "claim_funds",
  "params": [
    "GB...CALLER_ADDRESS...",
    1
  ]
}
```

### refund

```rust
pub fn refund(env: Env, campaign_id: u64, donor: Address) -> Result<(), ContractError>
```

Arguments

- `env` - Contract environment.
- `campaign_id` - ID of the expired campaign.
- `donor` - Address reclaiming its contribution.

Authorization

- `donor` must authenticate the call via `donor.require_auth()`. A missing or
  invalid signature is rejected by Soroban host authorization.

Emitted events

- Emits `(symbol_short!("refund"),)` carrying `RefundEvent { campaign_id, donor, amount: donated }`.

Returns

- `Ok(())` on success. (Note: returns `Result<(), ContractError>`, does not return the amount).

Errors

- `ContractPaused` while the contract is paused.
- `ReentrancyDetected` if the reentrancy lock is already held.
- `CampaignNotFound` if the campaign ID does not exist.
- `RefundNotAllowed` if the campaign status is not `Expired` or if `raised_amount >= target_amount`.
- `NothingToRefund` if the donor has no recorded contribution remaining.
- `ArithmeticError` if campaign raised_amount underflows.
- `RefundTransferFailed` if the token transfer to the donor fails.

Example illustrative invocation (not executed):

```json
{
  "method": "refund",
  "params": [
    1,
    "GD...DONOR_ADDRESS..."
  ]
}
```

### upgrade

```rust
pub fn upgrade(env: Env, new_wasm_hash: soroban_sdk::BytesN<32>) -> Result<(), ContractError>
```

Arguments

- `env` - Contract environment.
- `new_wasm_hash` - 32-byte hash (`soroban_sdk::BytesN<32>`) of the newly uploaded WASM bytecode.

Authorization

- Current upgrade `owner` must authenticate the call via `owner.require_auth()`.

Emitted events

- Emits `(symbol_short!("Upgraded"),)` carrying `new_wasm_hash` (`BytesN<32>`).

Returns

- `Ok(())` on success.

Errors

- `NotInitialized` if the contract is not initialized.

An unauthenticated owner is rejected by Soroban host authorization.

Example illustrative invocation (not executed):

```json
{
  "method": "upgrade",
  "params": [
    "0102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f20"
  ]
}
```

### get_owner

```rust
pub fn get_owner(env: Env) -> Result<Address, ContractError>
```

Arguments

- `env` - Contract environment.

Authorization

- None (public read-only query).

Emitted events

- None.

Returns

- `Ok(Address)` returning the current contract owner address.

Errors

- `NotInitialized` if the contract is not initialized.

Example illustrative invocation (not executed):

```json
{
  "method": "get_owner",
  "params": []
}
```

### set_owner

```rust
pub fn set_owner(env: Env, new_owner: Address) -> Result<(), ContractError>
```

Arguments

- `env` - Contract environment.
- `new_owner` - Address to receive owner rights.

Authorization

- Current upgrade `owner` must authenticate the call via `owner.require_auth()`.

Emitted events

- Emits `(symbol_short!("OwnerSet"),)` carrying `new_owner` (`Address`).

Returns

- `Ok(())` on success.

Errors

- `NotInitialized` if the contract is not initialized.

An unauthenticated owner is rejected by Soroban host authorization.

Example illustrative invocation (not executed):

```json
{
  "method": "set_owner",
  "params": [
    "GA7QYNF7SOWQ3GLR2BGMZEHXAVIRZA4KVWLTJJFC7MGXUA74P7UJVSGZ"
  ]
}
```

### get_campaign

```rust
pub fn get_campaign(env: Env, campaign_id: u64) -> Result<Campaign, ContractError>
```

Arguments

- `env` - Contract environment.
- `campaign_id` - Campaign ID to retrieve.

Returns

- `Ok(Campaign)` with full campaign state.

Errors

- `CampaignNotFound` if the campaign ID does not exist.

Example illustrative invocation (not executed):

```json
{
  "method": "get_campaign",
  "params": [1]
}
```

### get_top_donors

```rust
pub fn get_top_donors(env: Env, campaign_id: u64) -> Result<Vec<(Address, i128)>, ContractError>
```

Arguments

- `env` - Contract environment.
- `campaign_id` - Campaign ID.

Returns

- `Ok(Vec<(Address, i128)>)` with the top five donors sorted by amount.

Errors

- `CampaignNotFound` if the campaign ID does not exist.

Example illustrative invocation (not executed):

```json
{
  "method": "get_top_donors",
  "params": [1]
}
```

### get_campaigns_by_creator

```rust
pub fn get_campaigns_by_creator(env: Env, creator: Address) -> Vec<Campaign>
```

- Arguments: `creator`, the creator address to match.
- Returns: all campaigns created by `creator`, with status derived for the current ledger time.
- Limit: none beyond the contract's existing campaign set; iteration spans campaign IDs from 1 to `NEXT - 1`.
- Errors: this function returns no `Result`/error; missing campaign slots are skipped.

### get_campaigns_paged

```rust
pub fn get_campaigns_paged(env: Env, offset: u64, limit: u32) -> Vec<Campaign>
```

- Arguments: `offset` is the number of campaign IDs to skip, and `limit` is the requested page size.
- Returns: matching campaigns with status derived for the current ledger time.
- Limit: `limit` is capped at 20; missing campaign IDs are skipped.
- Errors: this function returns no `Result`/error.

### get_campaigns

```rust
pub fn get_campaigns(env: Env, ids: Vec<u64>) -> Result<Vec<Option<Campaign>>, ContractError>
```

- Arguments: `ids`, a vector of campaign IDs.
- Returns: a vector in the same order as `ids`; an existing campaign is `Some(Campaign)`, and a missing campaign is `None`. Status is derived for the current ledger time.
- Limit: at most 50 IDs per call.
- Errors: `LimitExceeded` if more than 50 IDs are supplied.

### get_total_campaigns

```rust
pub fn get_total_campaigns(env: Env) -> u64
```

- Arguments: none.
- Returns: the total number of campaigns ever created (`NEXT_ID - 1`), including expired and cancelled campaigns.
- Limit/errors: no limit or contract error.

### get_time_left

```rust
pub fn get_time_left(env: Env, campaign_id: u64) -> Result<u64, ContractError>
```

- Arguments: `campaign_id`, the campaign to inspect.
- Returns: seconds remaining until the deadline, or `0` if the deadline has passed.
- Limit/errors: `CampaignNotFound` if the campaign does not exist.

### set_private

```rust
pub fn set_private(env: Env, id: u64, is_private: bool) -> Result<(), ContractError>
```

Only the creator can change an active campaign's privacy. Pass `true` to restrict donations to whitelisted addresses or `false` to reopen donations. Existing whitelist entries are preserved.

Errors:

- `ContractPaused` while the contract is paused.
- `CampaignNotFound` if the campaign ID does not exist.
- `CampaignNotActive` if the campaign derived status is not `Active`.

An unauthenticated campaign creator is rejected by Soroban host authorization.

### add_to_whitelist

```rust
pub fn add_to_whitelist(env: Env, id: u64, addresses: Vec<Address>) -> Result<(), ContractError>
```

- Arguments: `id`, the campaign ID; `addresses`, the addresses to allow.
- Returns: `Ok(())` after writing whitelist entries.
- Limit: at most 50 addresses per call.
- Errors: `ContractPaused` while paused; `LimitExceeded` if more than 50
  addresses are supplied; `CampaignNotFound` if the campaign does not exist.

  The campaign creator must authenticate. A missing or invalid signature is
  rejected by Soroban host authorization.

### add_update

```rust
pub fn add_update(env: Env, id: u64, content: String) -> Result<(), ContractError>
```

- Arguments: `id`, the campaign ID; `content`, the update text. The creator must authenticate.
- Returns: `Ok(())` after storing the update and publishing the update event.
- Limit: at most 10 updates per campaign; content must be 1 to `MAX_UPDATE_LEN` (500) bytes.
- Errors: `InvalidUpdateContent` for empty content or content over 500 bytes;
  `ContractPaused` while paused; `CampaignNotFound` if the campaign does not
  exist; `TooManyUpdates` after 10 updates.

  The campaign creator must authenticate. A missing or invalid signature is
  rejected by Soroban host authorization.

### get_updates

```rust
pub fn get_updates(env: Env, id: u64) -> Vec<Update>
```

- Arguments: `id`, the campaign ID.
- Returns: updates in chronological storage order. Each `Update` contains `content: String` and `timestamp: u64`.
- Limit: at most 10 updates per campaign.
- Errors: this function returns no `Result`/error. Unknown campaign IDs return an empty vector.

## Pause Behavior

The contract supports an administrative pause mechanism operated by the platform administrator via `pause` and `unpause`. When paused, the `ensure_not_paused` guard halts state-changing operations across the contract.

Specifically, calling any of the following functions while the contract is paused immediately returns `Err(ContractError::ContractPaused)`:
- `create_campaign`
- `donate`
- `cancel_campaign`
- `claim_funds`
- `refund`
- `add_update`
- `set_private`
- `add_to_whitelist`

The following functions are not blocked by `ensure_not_paused`:
- `claim_refund`: intentionally remains available during a pause so donors can reclaim funds from already-cancelled campaigns.
- `unpause`: enables the platform administrator to restore normal operations.
- `initialize` and `pause`: lifecycle and pause administration.
- `upgrade` and `set_owner`: emergency maintenance operations guarded by owner authentication.
- `get_owner` and all read-only getters (`get_campaign`, `get_top_donors`, `get_campaigns_by_creator`, `get_campaigns_paged`, `get_campaigns`, `get_total_campaigns`, `get_time_left`, `get_updates`).

## Refund Mechanisms: `refund` vs. `claim_refund`

The contract provides two distinct refund mechanisms tailored to different campaign states:

- **`refund` (Expired Campaigns Below Target):**
  When a campaign reaches its deadline without meeting its funding target (`status == Expired` and `raised_amount < target_amount`), donors reclaim their contributions via `refund(env, campaign_id, donor)`. This function is guarded by `ensure_not_paused` (blocked with `ContractPaused` while the contract is paused). It returns `Result<(), ContractError>` (`Ok(())` on success; does not return the amount). If the donor has no contribution recorded, it returns `ContractError::NothingToRefund`. The token is sent back with `try_transfer`; a failed transfer returns `ContractError::RefundTransferFailed`. Subtracting the refunded amount from `raised_amount` uses `checked_sub` and returns `ContractError::ArithmeticError` on underflow.
- **`claim_refund` (Cancelled Campaigns):**
  When a campaign is cancelled by its creator (`status == Cancelled`), donors reclaim their contributions via `claim_refund(env, donor, campaign_id)`. This function is intentionally not guarded by `ensure_not_paused`, allowing donors to recover funds even if the contract is paused. It returns `Result<i128, ContractError>` (`Ok(amount)` where `amount` is the refunded amount in stroops). If the donor has no contribution recorded, it returns `ContractError::NothingToRefund`.

| Property | `refund` | `claim_refund` |
|---|---|---|
| **Target Campaign State** | Expired campaigns that failed to reach their target (`status == Expired` and `raised_amount < target_amount`). | Cancelled campaigns (`status == Cancelled`). |
| **Return Value** | `Result<(), ContractError>` — returns `Ok(())` on success (does not return amount). | `Result<i128, ContractError>` — returns `Ok(amount)` where `amount` is the refunded amount in stroops. |
| **Pause Behavior** | Guarded by `ensure_not_paused`: blocked while paused (`ContractPaused`). | Not guarded by `ensure_not_paused`: donors can reclaim their contributions even while paused. |
| **Emitted Event** | `(symbol_short!("refund"),)` with payload `RefundEvent { campaign_id, donor, amount }`. | `(symbol_short!("refund"), campaign_id)` with payload `RefundEvent { campaign_id, donor, amount }`. |
| **Empty Contribution Error** | `ContractError::NothingToRefund` | `ContractError::NothingToRefund` |
| **Invalid State Error** | `ContractError::RefundNotAllowed` | `ContractError::CampaignNotCancelled` |

## Status derivation

Read functions derive `Campaign.status` at read time through `derive_status(now, campaign)`:

1. Terminal statuses `Claimed` and `Cancelled` are preserved and never downgraded.
2. If `raised_amount >= target_amount`, the status is `Funded`.
3. Otherwise, if `now > deadline`, the status is `Expired`.
4. Otherwise, the status is `Active`.

This read-time value is not always written back to persistent storage. Stored `status` can lag behind the ledger timestamp until a mutation or status-sync path updates it.

## Public limit constants

| Constant | Value | Purpose |
|---|---:|---|
| `FEE_BPS` | `100` | Platform fee: 1% |
| `FEE_DENOMINATOR` | `10_000` | Basis-point denominator |
| `MIN_DONATION` | `1_000_000` | Minimum donation, in stroops |
| `MIN_TARGET` | `10_000_000` | Minimum target, in stroops |
| `MAX_DURATION` | `31_536_000` | Maximum campaign duration, in seconds |
| `MAX_CAMPAIGNS_PER_CREATOR` | `10` | Maximum campaigns owned by one creator |
| `MAX_BENEFICIARIES` | `10` | Maximum beneficiaries per campaign |
| `MAX_WHITELIST_BATCH_SIZE` | `50` | Maximum addresses added to a whitelist per call |
| `MAX_TITLE_LEN` | `50` | Maximum title length |
| `MAX_DESCRIPTION_LENGTH` | `500` | Maximum description length |
| `MAX_METADATA_URI_LEN` | `256` | Maximum metadata URI length |
| `MAX_UPDATE_LEN` | `500` | Maximum campaign update length in bytes |
| `MAX_COMMENT_LEN` | `250` | Maximum donation comment length |
| `CREATION_FEE_STROOPS` | `100_000` | Campaign creation fee, in stroops |

Additional public API limits not backed by named constants: a paged read returns at most 20 campaigns, a batch read accepts at most 50 IDs, and a campaign can contain at most 10 updates.

## ContractError Reference

The table contains all 37 `ContractError` variants. Numeric codes are the contract ABI values and are also used by [`frontend/src/lib/contractErrors.ts`](../frontend/src/lib/contractErrors.ts).

| Code | Variant | Trigger condition |
|---:|---|---|
| 1 | `Unauthorized` | An authenticated `claim_funds` caller is neither the campaign creator nor a beneficiary. |
| 2 | `InvalidDeadline` | Campaign deadline is not strictly in the future. |
| 3 | `InvalidAmount` | Donation or `max_per_donor` is below `MIN_DONATION`, or payout/ID arithmetic overflows. |
| 4 | `CampaignNotFound` | No campaign exists for the requested ID. |
| 5 | `InvalidToken` | Accepted token contract does not expose the required interface. |
| 6 | `CampaignNotActive` | Donation, cancellation or a privacy change is attempted when the campaign is not active. |
| 7 | `ClaimNotAllowed` | Campaign is cancelled or claim is attempted before the campaign is eligible. |
| 8 | `AlreadyClaimed` | Campaign funds have already been claimed. |
| 9 | `ReentrancyDetected` | A temporary reentrancy lock is already held. |
| 10 | `EmptyTitle` | Campaign title is empty. |
| 11 | `NothingToClaim` | Claim is attempted with no raised amount. |
| 12 | `InvalidShares` | Beneficiary list is empty or shares do not sum to 10,000. |
| 13 | `TokenTransferFailed` | A donation token transfer fails. Claim payout transfers trap on failure instead of returning this error. |
| 14 | `NotInitialized` | Required initialized owner/admin state is absent. |
| 15 | `AlreadyInitialized` | Persistent admin state exists before initialization. |
| 16 | `InvalidDuration` | Campaign deadline is more than `MAX_DURATION` seconds away. |
| 17 | `TargetTooLow` | Target is below `MIN_TARGET`. |
| 18 | `ExceedsDonorCap` | Donation would exceed `max_per_donor`. |
| 19 | `InvalidMetadataUri` | Metadata URI does not use an accepted `https://` or `ipfs://` prefix. |
| 20 | `MetadataUriTooLong` | Metadata URI exceeds `MAX_METADATA_URI_LEN`. |
| 21 | `InvalidUrl` | URL validation fails; currently never returned by the current contract call paths. |
| 22 | `ArithmeticError` | Checked arithmetic fails during settlement or accounting. |
| 23 | `LimitExceeded` | Creator or batch/API limit is exceeded. |
| 24 | `InvalidTitle` | Title exceeds `MAX_TITLE_LEN`. |
| 25 | `CreationFeeTransferFailed` | The campaign creation fee transfer fails. |
| 26 | `InvalidUpdateContent` | Campaign update content is empty or exceeds 500 bytes. |
| 27 | `TooManyUpdates` | A campaign already has 10 updates. |
| 28 | `InvalidBeneficiary` | The contract address is named as a beneficiary. |
| 29 | `CommentTooLong` | Donation comment exceeds `MAX_COMMENT_LEN`. |
| 30 | `InvalidCategory` | Category is not `medical`, `food`, `shelter`, `education`, `relief`, or `other`. |
| 31 | `NotWhitelisted` | The donor is not in a private campaign's whitelist. |
| 32 | `DescriptionTooLong` | Description exceeds `MAX_DESCRIPTION_LENGTH`. |
| 33 | `ContractPaused` | A state-changing call is made while the contract is paused. |
| 34 | `RefundNotAllowed` | Refund is requested before expiry or for a funded campaign. |
| 35 | `CampaignNotCancelled` | Refund is requested but the campaign is not cancelled. |
| 36 | `NothingToRefund` | The donor has no contribution left to refund. |
| 37 | `RefundTransferFailed` | The token transfer for a refund fails. |

> [!NOTE]
> Codes 29 and 30 are declared out of order in the Rust enum (`InvalidCategory` is declared before `CommentTooLong`), but the numeric ABI codes are what integrators must use.

## Storage Key Patterns

| Key | Storage type | Value type |
|---|---|---|
| `NEXT` | Instance | `u64` next campaign ID; persistent fallback is migrated to instance storage during reads |
| `LOCK` | Temporary | `bool` reentrancy lock |
| `ADMIN` | Persistent | `Address` platform administrator |
| `OWNER` | Instance | `Address` upgrade owner |
| `PAUSED` | Instance | `bool` pause state |
| `(CMP, campaign_id)` | Persistent | `Campaign` |
| `(TDON, campaign_id)` | Persistent | `Vec<(Address, i128)>` top donors |
| `(CCNT, creator)` | Persistent | `u32` creator campaign count |
| `(DCON, campaign_id, donor)` | Persistent | `i128` donor contribution total |
| `(WLST, campaign_id, address)` | Persistent | `bool` whitelist entry |
| `(UPCT, campaign_id)` | Persistent | `u32` update count |
| `(UPDT, campaign_id, index)` | Persistent | `Update` |

### Campaign Struct Fields

- `id` - campaign ID
- `creator` - address of campaign creator
- `beneficiaries` - share recipients and basis points
- `title` - campaign title
- `description` - optional long-form campaign description. Stored in persistent storage; each additional character costs about 8 bytes of ledger entry space, so the contract caps it at 500 characters (`DescriptionTooLong`).
- `metadata_uri` - metadata resource URI
- `category` - browsing category symbol. Use a stable predefined symbol (`medical`, `food`, `shelter`, `education`, `relief`, or `other`) so clients can filter reliably.
- `target_amount` - funding goal in stroops
- `raised_amount` - current donated total in stroops
- `deadline` - Unix timestamp when donations end
- `accepted_token` - token contract address for donations
- `status` - campaign lifecycle state, derived at read time
- `max_per_donor` - optional maximum contribution per donor
- `website` - optional website URL
- `twitter` - optional Twitter URL
- `is_private` - whether the campaign requires whitelist membership
- `was_extended` - whether the campaign deadline was extended

`website`, `twitter`, `is_private`, and `was_extended` are not set by any
current entry point; they retain their initialized values.
