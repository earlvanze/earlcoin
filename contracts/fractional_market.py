"""fre.market current-fractional-ASA exchange.

Atomic USDC settlement for Algorand property ASAs with decimals. Each listed
ASA has a box containing its USDC-micro bid and ask per whole token. A trade is a
two-transaction group and cannot settle one leg without the other.

Box: uint64 ASA ID -> uint64 bid + uint64 ask, both USDC-micro per whole token.
"""

from pyteal import *

ADMIN = Bytes("admin")
USDC_ASA = Bytes("usdc_asa")
KYC_APP = Bytes("kyc_app")
PAUSED = Bytes("paused")
LISTING_COUNT = Bytes("listing_count")


def approval_program():
    is_admin = Txn.sender() == App.globalGet(ADMIN)
    usdc_asa = App.globalGet(USDC_ASA)
    kyc_app = App.globalGet(KYC_APP)
    paused = App.globalGet(PAUSED)

    asset_id = Txn.assets[0]
    box_key = Itob(asset_id)
    box_length = App.box_length(box_key)
    box_price = App.box_get(box_key)
    asset_decimals = AssetParam.decimals(asset_id)
    amount = Btoi(Txn.application_args[1])
    settlement_amount = ScratchVar(TealType.uint64)
    quote_price = ScratchVar(TealType.uint64)

    verified = App.localGetEx(Txn.sender(), kyc_app, Bytes("verified"))
    blocked = App.localGetEx(Txn.sender(), kyc_app, Bytes("blocked"))
    expires = App.localGetEx(Txn.sender(), kyc_app, Bytes("expires"))

    def require_kyc():
        return Seq(
            Assert(kyc_app > Int(0)),
            Assert(Txn.applications.length() >= Int(1)),
            Assert(Txn.applications[1] == kyc_app),
            verified,
            blocked,
            expires,
            Assert(verified.hasValue()),
            Assert(blocked.hasValue()),
            Assert(expires.hasValue()),
            Assert(verified.value() == Int(1)),
            Assert(blocked.value() == Int(0)),
            Assert(Or(expires.value() == Int(0), expires.value() > Global.latest_timestamp())),
        )

    def load_quote(offset):
        return Seq(
            Assert(paused == Int(0)),
            Assert(Txn.assets.length() >= Int(2)),
            Assert(Txn.assets[1] == usdc_asa),
            Assert(amount > Int(0)),
            box_price,
            Assert(box_price.hasValue()),
            Assert(Len(box_price.value()) == Int(16)),
            quote_price.store(Btoi(Extract(box_price.value(), Int(offset), Int(8)))),
            Assert(quote_price.load() > Int(0)),
            asset_decimals,
            Assert(asset_decimals.hasValue()),
            settlement_amount.store(
                WideRatio(
                    [amount, quote_price.load()],
                    [Exp(Int(10), asset_decimals.value())],
                )
            ),
            Assert(settlement_amount.load() > Int(0)),
        )

    on_create = Seq(
        Assert(Txn.rekey_to() == Global.zero_address()),
        App.globalPut(ADMIN, Txn.sender()),
        App.globalPut(PAUSED, Int(1)),
        App.globalPut(LISTING_COUNT, Int(0)),
        Approve(),
    )

    setup = Seq(
        Assert(is_admin),
        Assert(usdc_asa == Int(0)),
        Assert(kyc_app == Int(0)),
        Assert(Txn.application_args.length() == Int(3)),
        Assert(Btoi(Txn.application_args[1]) > Int(0)),
        Assert(Btoi(Txn.application_args[2]) > Int(0)),
        App.globalPut(USDC_ASA, Btoi(Txn.application_args[1])),
        App.globalPut(KYC_APP, Btoi(Txn.application_args[2])),
        App.globalPut(PAUSED, Int(0)),
        Approve(),
    )

    set_asset = Seq(
        Assert(is_admin),
        Assert(Txn.assets.length() >= Int(1)),
        Assert(Txn.application_args.length() == Int(3)),
        Assert(Len(Txn.application_args[1]) == Int(8)),
        Assert(Len(Txn.application_args[2]) == Int(8)),
        Assert(Btoi(Txn.application_args[2]) > Int(0)),
        asset_decimals,
        Assert(asset_decimals.hasValue()),
        Assert(asset_decimals.value() > Int(0)),
        Assert(asset_id != usdc_asa),
        box_length,
        If(Not(box_length.hasValue())).Then(
            App.globalPut(LISTING_COUNT, App.globalGet(LISTING_COUNT) + Int(1))
        ),
        App.box_put(box_key, Concat(Txn.application_args[1], Txn.application_args[2])),
        Approve(),
    )

    remove_asset = Seq(
        Assert(is_admin),
        Assert(App.box_delete(box_key)),
        App.globalPut(LISTING_COUNT, App.globalGet(LISTING_COUNT) - Int(1)),
        Approve(),
    )

    # Group: [app call buy(amount), USDC transfer user -> app].
    buy = Seq(
        Assert(Global.group_size() == Int(2)),
        Assert(Txn.rekey_to() == Global.zero_address()),
        require_kyc(),
        load_quote(8),
        Assert(Gtxn[1].type_enum() == TxnType.AssetTransfer),
        Assert(Gtxn[1].sender() == Txn.sender()),
        Assert(Gtxn[1].xfer_asset() == usdc_asa),
        Assert(Gtxn[1].asset_receiver() == Global.current_application_address()),
        Assert(Gtxn[1].asset_amount() == settlement_amount.load()),
        Assert(Gtxn[1].asset_close_to() == Global.zero_address()),
        Assert(Gtxn[1].rekey_to() == Global.zero_address()),
        Assert(Gtxn[1].asset_sender() == Global.zero_address()),
        InnerTxnBuilder.Begin(),
        InnerTxnBuilder.SetFields({
            TxnField.type_enum: TxnType.AssetTransfer,
            TxnField.xfer_asset: asset_id,
            TxnField.asset_amount: amount,
            TxnField.asset_receiver: Txn.sender(),
            TxnField.fee: Int(0),
        }),
        InnerTxnBuilder.Submit(),
        Approve(),
    )

    # Group: [app call sell(amount), property ASA transfer user -> app].
    sell = Seq(
        Assert(Global.group_size() == Int(2)),
        Assert(Txn.rekey_to() == Global.zero_address()),
        require_kyc(),
        load_quote(0),
        Assert(Gtxn[1].type_enum() == TxnType.AssetTransfer),
        Assert(Gtxn[1].sender() == Txn.sender()),
        Assert(Gtxn[1].xfer_asset() == asset_id),
        Assert(Gtxn[1].asset_receiver() == Global.current_application_address()),
        Assert(Gtxn[1].asset_amount() == amount),
        Assert(Gtxn[1].asset_close_to() == Global.zero_address()),
        Assert(Gtxn[1].rekey_to() == Global.zero_address()),
        Assert(Gtxn[1].asset_sender() == Global.zero_address()),
        InnerTxnBuilder.Begin(),
        InnerTxnBuilder.SetFields({
            TxnField.type_enum: TxnType.AssetTransfer,
            TxnField.xfer_asset: usdc_asa,
            TxnField.asset_amount: settlement_amount.load(),
            TxnField.asset_receiver: Txn.sender(),
            TxnField.fee: Int(0),
        }),
        InnerTxnBuilder.Submit(),
        Approve(),
    )

    admin_optin = Seq(
        Assert(is_admin),
        InnerTxnBuilder.Begin(),
        InnerTxnBuilder.SetFields({
            TxnField.type_enum: TxnType.AssetTransfer,
            TxnField.xfer_asset: asset_id,
            TxnField.asset_amount: Int(0),
            TxnField.asset_receiver: Global.current_application_address(),
            TxnField.fee: Int(0),
        }),
        InnerTxnBuilder.Submit(),
        Approve(),
    )

    admin_withdraw = Seq(
        Assert(is_admin),
        InnerTxnBuilder.Begin(),
        InnerTxnBuilder.SetFields({
            TxnField.type_enum: TxnType.AssetTransfer,
            TxnField.xfer_asset: asset_id,
            TxnField.asset_amount: Btoi(Txn.application_args[1]),
            TxnField.asset_receiver: Txn.sender(),
            TxnField.fee: Int(0),
        }),
        InnerTxnBuilder.Submit(),
        Approve(),
    )

    method = Txn.application_args[0]
    calls = Seq(
        Assert(Txn.rekey_to() == Global.zero_address()),
        Cond(
            [method == Bytes("setup"), setup],
            [method == Bytes("set_asset"), set_asset],
            [method == Bytes("remove_asset"), remove_asset],
            [method == Bytes("buy"), buy],
            [method == Bytes("sell"), sell],
            [method == Bytes("admin_optin"), admin_optin],
            [method == Bytes("admin_withdraw"), admin_withdraw],
            [method == Bytes("toggle_pause"), Seq(Assert(is_admin), App.globalPut(PAUSED, Int(1) - paused), Approve())],
        ),
    )

    return Cond(
        [Txn.application_id() == Int(0), on_create],
        [Txn.on_completion() == OnComplete.NoOp, calls],
        [Txn.on_completion() == OnComplete.UpdateApplication, Seq(
            Assert(Txn.rekey_to() == Global.zero_address()),
            Assert(is_admin),
            Assert(paused == Int(1)),
            Approve(),
        )],
        # Deleting a custody application can strand opted-in assets. Upgrades
        # remain available to the administrator, but deletion is fail-closed.
        [Txn.on_completion() == OnComplete.DeleteApplication, Reject()],
        [Txn.on_completion() == OnComplete.OptIn, Seq(Assert(Txn.rekey_to() == Global.zero_address()), Approve())],
        [Txn.on_completion() == OnComplete.CloseOut, Seq(Assert(Txn.rekey_to() == Global.zero_address()), Approve())],
    )


def clear_state_program():
    return Return(Txn.rekey_to() == Global.zero_address())


if __name__ == "__main__":
    import os

    output = os.path.join(os.path.dirname(__file__), "build")
    os.makedirs(output, exist_ok=True)
    approval = compileTeal(approval_program(), Mode.Application, version=8)
    clear = compileTeal(clear_state_program(), Mode.Application, version=8)
    with open(os.path.join(output, "fractional_market_approval.teal"), "w") as handle:
        handle.write(approval)
    with open(os.path.join(output, "fractional_market_clear.teal"), "w") as handle:
        handle.write(clear)
