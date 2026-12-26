#!/usr/bin/env bash
# validate every area-summary product against the schema version it declares;
# exit non-zero on any gated failure. twin of the manifest validator kept in
# the project's private records,
# declared-version-resolving: each product declares schema_version and the
# validator resolves that to the matching schema. area-summary.v2 products are
# gated against schemas/area-summary.v2.schema.json. legacy generations
# (0.1.0, 0.2.0, area-summary.v1) have no authored version schema yet; they are
# reported as advisory against the base schemas/area-summary.schema.json and do
# not affect the exit code, upgrading to v2 opportunistically when their
# builders are next touched.
# run from the repo root: bash scripts/validate_area_summaries.sh
# review gates run this before any commit touching an area_summary product or an
# area-summary builder.
set -uo pipefail
cd "$(dirname "$0")/.."

gate_total=0
gate_fails=0
adv_total=0
adv_pass=0
adv_fail=0

# resolve a declared schema_version to its authored schema file; empty means no
# version schema is authored yet (legacy, advisory-only).
resolve_schema() {
  case "$1" in
    area-summary.v2) echo "schemas/area-summary.v2.schema.json" ;;
    *) echo "" ;;
  esac
}

# each file is validated by its own check-jsonschema call, several calls at a
# time (VALIDATE_JOBS, by default one for each processor); the loops below read
# the kept outputs in file order, so the report does not depend on which call
# ended first. a file whose call left no output fails, as one that did not pass
out_dir=$(mktemp -d)
trap 'rm -rf "$out_dir"' EXIT
export out_dir
jobs_n=${VALIDATE_JOBS:-$(getconf _NPROCESSORS_ONLN 2>/dev/null || echo 4)}

# reads "schema<TAB>file" lines and validates each file against its schema
validate_all() {
  tr '\t\n' '\0\0' | xargs -0 -n 2 -P "$jobs_n" bash -c '
    uvx check-jsonschema --base-uri "file://$PWD/schemas/" --schemafile "$1" "$2" > "$out_dir/${2//\//__}" 2>&1
    exit 0' _
}
output_of() { cat "$out_dir/${1//\//__}" 2>/dev/null; }

# the declared version of every product, read in one pass: "version<TAB>file",
# the version empty when the file does not parse or declares none
versions=$(python3 - apps/regions/*/data/area_summary_*.json <<'PY'
import json, sys
for path in sys.argv[1:]:
    if path.endswith(".columns.json"):
        continue
    try:
        version = json.load(open(path)).get("schema_version") or ""
    except Exception:
        version = ""
    print(f"{version}\t{path}")
PY
)

uvx check-jsonschema --version > /dev/null 2>&1  # one install, before the calls run together
{
  while IFS= read -r row; do
    ver=${row%%$'\t'*}; f=${row#*$'\t'}
    [ -n "$ver" ] || continue
    schema=$(resolve_schema "$ver")
    printf '%s\t%s\n' "${schema:-schemas/area-summary.schema.json}" "$f"
  done <<<"$versions"
  for f in apps/regions/*/data/area_summary_*.columns.json; do
    [ -e "$f" ] && printf '%s\t%s\n' schemas/area-summary-columns.v1.schema.json "$f"
  done
  for mf in docs/manifests/area-summary-columns.manifest.json docs/manifests/superseded/*.manifest.json; do
    [ -f "$mf" ] && printf '%s\t%s\n' schemas/data-manifest.schema.json "$mf"
  done
} | validate_all

for f in apps/regions/*/data/area_summary_*.json; do
  # columnar transports are gated below against their own schema
  case "$f" in *.columns.json) continue ;; esac
  ver=$(awk -F '\t' -v f="$f" '$2 == f { print $1 }' <<<"$versions")
  if [ -z "$ver" ]; then
    echo "GATE FAIL (no schema_version): $f"
    gate_total=$((gate_total+1)); gate_fails=$((gate_fails+1)); continue
  fi
  schema=$(resolve_schema "$ver")
  if [ -n "$schema" ]; then
    gate_total=$((gate_total+1))
    out=$(output_of "$f")
    if grep -q "ok --" <<<"$out"; then
      echo "GATE PASS ($ver): $f"
    else
      echo "GATE FAIL ($ver): $f"
      grep '::\$' <<<"$out" | head -8
      gate_fails=$((gate_fails+1))
    fi
  else
    adv_total=$((adv_total+1))
    out=$(output_of "$f")
    if grep -q "ok --" <<<"$out"; then
      echo "legacy-advisory PASS ($ver): $f"
      adv_pass=$((adv_pass+1))
    else
      echo "legacy-advisory FAIL ($ver): $f"
      adv_fail=$((adv_fail+1))
    fi
  fi
done

# derived columnar transports (apps/regions/*/data/area_summary_*.columns.json)
# are gated against their own schema, and the tracked manifest against the data
# manifest schema; the byte-for-byte round trip to the governed products is
# scripts/build_area_summary_columns.py --check, a separate CI step.
col_total=0
col_fails=0
for f in apps/regions/*/data/area_summary_*.columns.json; do
  [ -e "$f" ] || continue
  col_total=$((col_total+1))
  out=$(output_of "$f")
  if grep -q "ok --" <<<"$out"; then
    echo "COLUMNS PASS: $f"
  else
    echo "COLUMNS FAIL: $f"
    grep '::\$' <<<"$out" | head -8
    col_fails=$((col_fails+1))
  fi
done
for mf in docs/manifests/area-summary-columns.manifest.json docs/manifests/superseded/*.manifest.json; do
  [ -f "$mf" ] || continue
  col_total=$((col_total+1))
  out=$(output_of "$mf")
  if grep -q "ok --" <<<"$out"; then
    echo "COLUMNS PASS: $mf"
  else
    echo "COLUMNS FAIL: $mf"
    col_fails=$((col_fails+1))
  fi
done
gate_total=$((gate_total+col_total))
gate_fails=$((gate_fails+col_fails))

echo "gate: $((gate_total-gate_fails))/$gate_total gated files pass (area-summary.v2 products, columnar transports and their manifest)"
echo "legacy-advisory (non-gating): $adv_pass/$adv_total pass against base schema, $adv_fail fail"
exit $gate_fails
