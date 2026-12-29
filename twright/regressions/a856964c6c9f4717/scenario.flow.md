---
name: Paid booking lookup timeout then retry
---

## Steps
1. Open the order management page for a paid reservation already on file for traveler Mira Lane, and start listening for uncaught browser exceptions.
2. Enter the fresh confirmation number and last name Lane, submit Search Order, wait until the order query POST fully completes after the first airline retrieve read timeout, and record the actual page content immediately.
3. Submit the same lookup again even if no alert appeared, wait until the second order query POST fully completes after retrieve recovery, and record the resulting page and any uncaught exceptions.

## Expected Outcome
- After the recovered lookup of the same paid booking, the traveler sees the Booking Details heading.
