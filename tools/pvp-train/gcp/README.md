# Running PvP jobs on Google Cloud

`run-on-gcp.sh` runs one job (self-play data, a meta, a benchmark…) on a Google Cloud Spot VM. It brings the results home and deletes the VM.

A c4a-highcpu-72 (72 ARM cores) is about 7 Macs for about 0.38 € an hour.

## Once
- The gcloud CLI on the Mac, logged in to project `mydexpogo`. Check with `gcloud auth list` and `gcloud config get project`.
- The first `gcloud compute ssh` creates `~/.ssh/google_compute_engine`.
- `pnpm rust:prep` writes the fighter data the job needs, to `$TMPDIR/mydexpogo-pvp-rust`. Run it again whenever the fighters change.

## Running a job
```bash
# 1. Dry run: prints the machine, the price and the maximum cost; launches nothing.
tools/pvp-train/gcp/run-on-gcp.sh --job tools/pvp-train/gcp/jobs/selfplay.sh --hours 2 \
  --out tools/pvp-train/data/gen5 \
  --file packages/shared/src/data/pvpNnWeights.ts --file packages/shared/src/data/pvpPolicyWeights.ts
# 2. Hakim agrees with that cost: the same command with --yes.
```

The script then does everything in order:
1. It packs the Rust sources, the fighter data, the job and the `--file` files.
2. It creates the VM, trying europe-west4-a, then b, then c.
3. It builds the Rust code there, runs the job, and prints its progress every minute.
4. It downloads `$OUT` into `--out`. Positions travel as float16 and are converted back to `positions.f32`.
5. It deletes the VM, then lists the instances and disks left; both lists should be empty.

Results land in `tools/pvp-train/data/` (git-ignored). The training scripts read them directly, for example `train_policy.py --data tools/pvp-train/data/gen5/oracle`.

## Writing a job
A job is a bash script that runs on the VM. Ready-made jobs live in `tools/pvp-train/gcp/jobs/` (`selfplay-gbl2026.sh`, `meta-open-gbl2026.sh`, `meta-mega-gbl2026.sh`, `show6-{great,ultra,master}-gbl2026.sh`). The VM provides:
- `$B`: the pvp-rust binary.
- `$DATA`: the fighter data.
- `$F`: the `--file` files, by name.
- `$OUT`: everything written there comes home.
- `$BUDGET_MIN`: the job's minutes. This is the VM lifetime minus 20 minutes for setup and the download.

The job must stop within `$BUDGET_MIN`, for example with `value-gen --minutes`. Google deletes the VM at the end of `--hours`, finished or not.

## Safety rules (no hard spending cap on Google Cloud)
- **Ask Hakim before every `--yes`**, giving him the dry run's figures.
- **Never create a VM by hand.** The script always sets:
  - `--provisioning-model=SPOT`;
  - `--instance-termination-action=DELETE`;
  - `--max-run-duration` (the hard lifetime);
  - `--boot-disk-auto-delete`.

  `--hours` is capped at 12.
- **One job at a time.** The script refuses to start while any VM exists. The quota is 96 cores across all regions, so a single 72-core VM at a time.
- **Ctrl-C or an error deletes the VM** (along with its results).
- **If the Mac crashes or the script is killed**, the VM still disappears at the end of `--hours`. Check with `gcloud compute instances list --project mydexpogo` and `gcloud compute disks list --project mydexpogo`.
- **Spot VMs can be preempted.** Preemption deletes the VM and loses its results, and you only pay for the time used. Prefer runs of 1 to 3 hours and chain several.
- **Billing:** the 15 € alert "MyDexPoGo compute" only sends emails. Downloads cost about 0.10 € a GB.

## Prices
Spot prices for C4A in europe-west4 (Cloud Billing catalog, 2026-12-10): 0.0043 € a core-hour plus 0.00049 € a GiB-hour.

| Machine | Cores | ≈ Macs | €/h |
|---|---|---|---|
| c4a-highcpu-16 | 16 | 1.5 | 0.08 |
| c4a-highcpu-32 | 32 | 3 | 0.17 |
| c4a-highcpu-72 | 72 | 7 | 0.38 |
