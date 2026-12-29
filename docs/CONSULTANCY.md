# Consultancy notes

Advisory only. These notes record options considered for PrismLab and are not commitments.

## Archived data for citations

Recorded November 30, 2026, for the pinned warming citations described in [case-research.md](case-research.md#pinned-warming-citations).

**Current choice (free).** Archived revisions are static files committed to Git and published with the GitHub Pages export. Git history and the append-only manifest record every published revision, and the preparation check refuses to overwrite a published file. No paid account, API key or credit card is needed. Each revision is about 15 KB (an 11 KB payload plus a 4 KB evidence CSV), so annual refreshes add very little.

**When to revisit.** Consider Amazon S3 with [Versioning and Object Lock](https://docs.aws.amazon.com/AmazonS3/latest/userguide/object-lock.html) in either of these cases:

- Archive history grows beyond the practical budget of the Git repository or the GitHub Pages site.
- An explicit retention requirement appears, such as write-once storage for a fixed period that Git and Pages cannot enforce.

**Pricing.** [S3 pricing](https://aws.amazon.com/s3/pricing/) is published by region and storage class. Neither has been chosen, so no price is recorded here. When they are chosen, record the dated price for that class and region in this file.

**Design constraint.** Keep revision IDs independent of the storage host. An ID is derived from the data digest, source, retrieval date, baseline, input digests and calculation version, never from a URL or bucket. A move to another host then changes only where `research/archive/warming/<id>.json` is fetched from, and existing citation links keep resolving.
