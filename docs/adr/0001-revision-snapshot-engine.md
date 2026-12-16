# ADR-0001: Approved states are snapshotted

## Decision

On first approval and on every reopen, write an immutable, deterministically ordered
`snapshotJson` and increment `revisionNumber`.

## Why

An approved report is an audited record, and live rows keep changing afterwards.

## Cost

The snapshot shape duplicates the live shape. Changes before approval are not captured. The
default export uses live data, so snapshots serve explicit revision requests only.
