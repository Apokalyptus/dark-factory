# Convert a Celsius forecast to Fahrenheit

## User need

Goal: A traveler needs to read a local weather forecast in familiar units without going online.

Scope: Convert one Celsius temperature per command. No graphical interface or reverse conversion.

## Acceptance criteria

AC-1: The command converts the freezing point of water correctly.

AC-2: The command accepts negative temperatures and preserves the correct sign.

## Examples

| Input or action | Expected result | Criterion |
| --- | --- | --- |
| `node convert.mjs 0` | `32 °F` | AC-1 |
| `node convert.mjs -40` | `-40 °F` | AC-2 |

## How to verify

Verification: Run each example as a separate CLI test. Check that the command exits successfully and prints exactly the expected value followed by a newline.

## References

Requirement: REQ-TEMP-1

Depends-on: none
