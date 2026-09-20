"""Verify that reviewed PyTeal source matches the checked-in TEAL artifacts."""

from pathlib import Path

from pyteal import Mode, compileTeal

from fractional_market import approval_program, clear_state_program


CONTRACTS_DIRECTORY = Path(__file__).resolve().parent


def verify(name, generated):
    artifact = CONTRACTS_DIRECTORY / "build" / f"fractional_market_{name}.teal"
    checked_in = artifact.read_text()
    if generated != checked_in:
        raise SystemExit(
            f"{artifact.name} does not match fractional_market.py; regenerate and review it"
        )
    print(f"{artifact.name}: source-identical")


verify("approval", compileTeal(approval_program(), Mode.Application, version=8))
verify("clear", compileTeal(clear_state_program(), Mode.Application, version=8))
