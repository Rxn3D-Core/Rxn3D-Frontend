# Case location tracking is separate from driver scanning (RXN-149)

- New plan key `tracking.case_location` (backend must be deployed and migrated first).
- Switched off: pick up / drop off is hidden in the V3 slip listing, virtual slip and QR chooser.
  Ready to send is unchanged.
- `tracking.driver_scanning` off: "Print driver slip" (row and bulk) and QR pick up / drop off are hidden.
- Actions are hidden only when the loaded entitlements say the feature is off, so office profiles
  (no lab entitlements) behave as before. The API remains the gate.
- The older `/lab-case-management/v2` listing is not changed.
