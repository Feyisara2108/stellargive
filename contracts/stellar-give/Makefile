CONTRACT_NAME=stellar_give
WASM_PATH=target/wasm32v1-none/release/$(CONTRACT_NAME).wasm
OPTIMIZED_WASM_PATH=target/wasm32v1-none/release/$(CONTRACT_NAME).optimized.wasm
NETWORK=testnet
RPC_URL=https://soroban-testnet.stellar.org
NETWORK_PASSPHRASE="Test SDF Network ; September 2015"
SOURCE?=alice
TOKEN?=
CREATOR?=
BENEFICIARY?=
# JSON list of [address, share_bps] pairs; shares must sum to 10000.
# Defaults to 100% for $(BENEFICIARY).
BENEFICIARIES?=[["$(BENEFICIARY)", 10000]]
DONOR?=
CAMPAIGN_ID?=1
AMOUNT?=1000000
TARGET?=10000000
DEADLINE?=2000000000
TITLE?="Stellar Relief Campaign"
DESCRIPTION?="Emergency relief for affected families."
METADATA_URI?="ipfs://placeholder"
CATEGORY?=relief
# Optional per-donor cap (i128); leave empty for no cap.
MAX_PER_DONOR?=
# donate: set ANON=true to hide the donor name; COMMENT is optional.
ANON?=false
COMMENT?=

.PHONY: test build wasm fixture optimize deploy invoke-create invoke-donate invoke-claim friendbot

test:
	cargo test

build:
	cargo build

wasm:
	cargo build --target wasm32v1-none --release

# Rebuilds the WASM used as the upgrade target in tests/test_upgrade.rs from
# ../upgrade-fixture and copies it into tests/fixtures/.
fixture:
	cd ../upgrade-fixture && cargo build --locked --release --target wasm32v1-none
	cp ../upgrade-fixture/target/wasm32v1-none/release/upgrade_fixture.wasm tests/fixtures/upgrade_fixture.wasm

optimize: wasm
	stellar contract optimize --wasm $(WASM_PATH)

friendbot:
	curl -s "https://friendbot.stellar.org/?addr=$(ADDRESS)" | cat

deploy: optimize
	stellar contract deploy \
		--network $(NETWORK) \
		--source-account $(SOURCE) \
		--wasm $(OPTIMIZED_WASM_PATH)

invoke-create:
	stellar contract invoke \
		--network $(NETWORK) \
		--source-account $(SOURCE) \
		--id $(CONTRACT_ID) \
		-- create_campaign \
		--creator $(CREATOR) \
		--beneficiaries '$(BENEFICIARIES)' \
		--title $(TITLE) \
		--description $(DESCRIPTION) \
		--metadata_uri $(METADATA_URI) \
		--category $(CATEGORY) \
		--target_amount $(TARGET) \
		--deadline $(DEADLINE) \
		--accepted_token $(TOKEN) \
		$(if $(MAX_PER_DONOR),--max_per_donor $(MAX_PER_DONOR))

invoke-donate:
	stellar contract invoke \
		--network $(NETWORK) \
		--source-account $(SOURCE) \
		--id $(CONTRACT_ID) \
		-- donate \
		--donor $(DONOR) \
		--campaign_id $(CAMPAIGN_ID) \
		--amount $(AMOUNT) \
		--is_anonymous $(ANON) \
		$(if $(COMMENT),--comment $(COMMENT))

invoke-claim:
	stellar contract invoke \
		--network $(NETWORK) \
		--source-account $(SOURCE) \
		--id $(CONTRACT_ID) \
		-- claim_funds \
		--beneficiary $(BENEFICIARY) \
		--campaign_id $(CAMPAIGN_ID)
