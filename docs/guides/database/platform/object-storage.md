## Object storage (D126)

Files use a private S3-compatible bucket (`nexus-dev` in local SeaweedFS). Keys have the form
`t/<tenant id>/<module>/<object id>` and contain no file names or personal data. The backend credential is
installation-scoped and the storage module checks the tenant prefix for each object operation.

Anonymous requests are refused. The backend can sign a POST for an exact key, byte count and content type
for up to 15 minutes, or sign an attachment download for up to 5 minutes. Whoever holds a signed link can
use it until it expires. The calling route must check tenant access and item visibility before issuing a link.
The storage foundation exposes no routes and grants no access to provider staff.
