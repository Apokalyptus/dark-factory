# Convert temperatures

Requirement: REQ-TEMP-1
Goal: A traveler needs to read Celsius forecasts in Fahrenheit.
Scope: Add one Celsius-to-Fahrenheit CLI command. Do not add a graphical interface or other units.
Depends-on: none
Verification: Run the CLI with 0 and -40. Compare the printed numbers to 32 and -40 respectively.
AC-1: Given 0 Celsius, the command prints 32 Fahrenheit.
AC-2: Given -40 Celsius, the command prints -40 Fahrenheit.
