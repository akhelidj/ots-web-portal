# ADR-0008: No shared types between portal and API

## Decision

Each app declares its own request and response types.

## Why

The portal's models carry offline-only fields, and a shared library would tie the two builds together.

## Cost

The compiler does not check the HTTP contract: renaming a server field needs a matching portal change.
