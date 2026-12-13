"""Verify every reviewed PyTeal source matches its checked-in TEAL artifacts."""

from pathlib import Path

from pyteal import Mode, compileTeal

from inkind_exchange import approval_program as inkind_approval, clear_state_program as inkind_clear
from kyc_registry import approval_program as kyc_approval, clear_state_program as kyc_clear
from treasury_escrow import approval_program as treasury_approval, clear_state_program as treasury_clear
from vote_delegation import approval_program as delegation_approval, clear_state_program as delegation_clear


CONTRACTS_DIRECTORY = Path(__file__).resolve().parent


def verify(name, generated):
    artifact = CONTRACTS_DIRECTORY / "build" / f"{name}.teal"
    checked_in = artifact.read_text()
    if generated != checked_in:
        raise SystemExit(
            f"{artifact.name} does not match {name.removesuffix('_approval').removesuffix('_clear')}.py; "
            "regenerate and review it"
        )
    print(f"{artifact.name}: source-identical")


verify("treasury_escrow_approval", compileTeal(treasury_approval(), Mode.Application, version=8))
verify("treasury_escrow_clear", compileTeal(treasury_clear(), Mode.Application, version=8))
verify("inkind_exchange_approval", compileTeal(inkind_approval(), Mode.Application, version=8))
verify("inkind_exchange_clear", compileTeal(inkind_clear(), Mode.Application, version=8))
verify("kyc_registry_approval", compileTeal(kyc_approval(), Mode.Application, version=8))
verify("kyc_registry_clear", compileTeal(kyc_clear(), Mode.Application, version=8))
verify("vote_delegation_approval", compileTeal(delegation_approval(), Mode.Application, version=8))
verify("vote_delegation_clear", compileTeal(delegation_clear(), Mode.Application, version=8))
