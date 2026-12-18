"""Metrics for the user study.  Usage: python analyze.py [data_folder]

Reads participants.csv, task-results.csv and sus.csv (see plan.md) and prints, per round and overall:
participants, task success rate (completed and not assisted), mean SUS, mean CSAT, and the change between rounds.
Standard library only.
"""
import csv
import sys
from collections import defaultdict
from pathlib import Path


def read(path):
    with open(path, newline="", encoding="utf-8") as f:
        return list(csv.DictReader(f))


def yes(value):
    return str(value).strip().upper() in ("Y", "YES", "1", "TRUE")


def sus_score(row):
    total = 0
    for i in range(1, 11):
        answer = int(row[f"q{i}"])
        if not 1 <= answer <= 5:
            raise ValueError(f"{row['participant']}: q{i} must be 1 to 5, got {answer}")
        total += (answer - 1) if i % 2 == 1 else (5 - answer)
    return total * 2.5


def mean(values):
    values = list(values)
    return sum(values) / len(values) if values else None


def fmt(value, suffix=""):
    return "n/a" if value is None else f"{value:.1f}{suffix}"


def main(folder):
    base = Path(folder)
    people = read(base / "participants.csv")
    tasks = read(base / "task-results.csv")
    sus = read(base / "sus.csv")

    rounds = sorted({r["round"] for r in people + tasks + sus})
    stats = {}
    for rnd in rounds + ["all"]:
        pick = (lambda rows: rows) if rnd == "all" else (lambda rows, rnd=rnd: [r for r in rows if r["round"] == rnd])
        t = pick(tasks)
        ok = [r for r in t if yes(r["completed"]) and not yes(r["assisted"])]
        times = [float(r["seconds"]) for r in t if r["seconds"].strip()]
        s = pick(sus)
        stats[rnd] = {
            "participants": len({r["participant"] for r in pick(people)}),
            "attempts": len(t),
            "success": 100.0 * len(ok) / len(t) if t else None,
            "median_seconds": sorted(times)[len(times) // 2] if times else None,
            "sus": mean(sus_score(r) for r in s),
            "csat": mean(float(r["csat"]) for r in s if r["csat"].strip()),
        }
    for rnd, v in stats.items():
        print(f"Round {rnd}: participants={v['participants']} task attempts={v['attempts']} "
              f"success={fmt(v['success'], '%')} median seconds/task={fmt(v['median_seconds'])} "
              f"SUS={fmt(v['sus'])} CSAT={fmt(v['csat'])}")

    by_task = defaultdict(lambda: [0, 0])
    for r in tasks:
        by_task[r["task"]][1] += 1
        if yes(r["completed"]) and not yes(r["assisted"]):
            by_task[r["task"]][0] += 1
    print("\nSuccess by task (all rounds):")
    for task in sorted(by_task):
        done, n = by_task[task]
        print(f"  {task}: {done}/{n} ({100.0 * done / n:.0f}%)")

    if len(rounds) >= 2:
        a, b = stats[rounds[0]], stats[rounds[-1]]
        if a["success"] is not None and b["success"] is not None and a["sus"] is not None and b["sus"] is not None:
            print(f"\nChange round {rounds[0]} -> {rounds[-1]}: success {b['success'] - a['success']:+.1f} points, "
                  f"SUS {b['sus'] - a['sus']:+.1f}")

    total = stats["all"]
    print("\nAgainst the thresholds in plan.md (Mức 4 / Mức 5):")
    print(f"  participants {total['participants']}  (5-9 / at least 10)")
    print(f"  success      {fmt(total['success'], '%')}  (>= 80% / >= 90%)")
    print(f"  SUS          {fmt(total['sus'])}  (>= 68 / >= 80)")
    print(f"  rounds       {len(rounds)}  (a before and after comparison needs 2)")


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "data")
