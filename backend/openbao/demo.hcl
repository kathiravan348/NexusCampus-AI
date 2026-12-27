# OpenBao for the local demo (NEX-887, D356): raft storage on a named volume, so the keys survive a restart, unlike the
# in-memory key store of `backend/compose.yaml`. `nexus-demo-up` initialises it once and unseals it at each start.
storage "raft" {
  path    = "/openbao/file"
  node_id = "nexus-demo"
}

listener "tcp" {
  address     = "0.0.0.0:8200"
  tls_disable = "true" # published on 127.0.0.1 only
}

disable_mlock = true
ui            = false
api_addr      = "http://127.0.0.1:8200"
cluster_addr  = "http://127.0.0.1:8201"
# The app token lives for a year and is renewed at each start, so a demo that rests for months still opens.
max_lease_ttl = "8784h"
