# ADR-0012: Signatures are immutable and frozen onto reports

## Decision

Account signatures (Inspector, Supervisor, Admin) are new immutable PNG files on every change.
Submission freezes a pointer to the inspector's, approval to the approver's. An Inspector
without one cannot change anything, and an approver without one cannot approve. Customers sign
per report and revision, once it is Approved or Closed. Signing is optional; the signer's name
is stored with the signature.

## Why

Changing a signature later must not change what a past revision exports.

## Cost

Signatures need a connection.
