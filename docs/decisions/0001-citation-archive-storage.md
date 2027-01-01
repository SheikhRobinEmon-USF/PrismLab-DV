# 1. Store citation archive revisions in the repository

Date: 2026-11-30

## Context

The warming case can cite a pinned archive revision (see [case-research.md](../case-research.md#pinned-warming-citations)). A cited link must keep resolving to the same value and evidence after the live snapshot is refreshed, so each revision needs durable, unchanging storage. The site is a static GitHub Pages export with no server, account or paid service.

## Decision

Archived revisions are static files committed to Git under `public/research/archive/warming/` and published with the Pages export. The manifest is append-only, and `scripts/warming_archive.py` refuses to overwrite a published file. A revision is about 15 KB (an 11 KB payload and a 4 KB evidence CSV), so an annual refresh adds little to the repository.

Revision IDs are derived from the data digest, source, retrieval date, baseline, input digests and calculation version. They never include a URL or bucket name, so the storage host can change without breaking existing links.

## Consequences

- No credentials or running costs are needed, and Git history records every published revision.
- Immutability is enforced by the archive script and code review, not by the storage layer. A force push could still rewrite history.
- Moving to another host later changes only where `research/archive/warming/<id>.json` is fetched from.

## When to revisit

Consider Amazon S3 with [Versioning and Object Lock](https://docs.aws.amazon.com/AmazonS3/latest/userguide/object-lock.html) if the archive outgrows what is practical for the repository or the Pages site, or if a retention requirement appears that Git cannot enforce, such as write-once storage for a fixed period. Record the storage class, region and dated [price](https://aws.amazon.com/s3/pricing/) in a new decision record at that point.
