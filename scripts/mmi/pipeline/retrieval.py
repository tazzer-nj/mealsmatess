#!/usr/bin/env python3
"""Deterministic, indexed recipe retrieval for MMI.

SQLite FTS5 is used for indexed text search. Only ACCEPTED records are
indexed; quarantined and human-review records never enter normal retrieval.
"""

from __future__ import annotations

import json
import re
import sqlite3
from pathlib import Path
from typing import Any, Iterable

DEFAULT_ACCEPTED = Path("data/mmi/validated/pilot-100-accepted.jsonl")
DEFAULT_DB = Path("data/mmi/retrieval/recipes.sqlite")


def _normalise(value: str) -> str:
    return re.sub(r"[^a-z0-9 ]+", " ", value.lower()).strip()


def _fts_query(value: str) -> str:
    tokens = [token for token in re.findall(r"[a-z0-9]{2,}", value.lower())]
    return " OR ".join(f'"{token}"' for token in tokens[:12])


def build_index(
    records: Iterable[dict[str, Any]],
    db_path: Path = DEFAULT_DB,
    statuses: tuple[str, ...] = ("ACCEPTED",),
) -> dict[str, int]:
    db_path.parent.mkdir(parents=True, exist_ok=True)
    if db_path.exists():
        db_path.unlink()
    con = sqlite3.connect(db_path)
    try:
        con.executescript(
            """
            CREATE TABLE recipes (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                description TEXT,
                cuisine TEXT,
                meal_category TEXT,
                prep_time_minutes REAL,
                cook_time_minutes REAL,
                difficulty TEXT,
                servings INTEGER,
                review_status TEXT NOT NULL,
                dietary_tags TEXT NOT NULL,
                allergens TEXT NOT NULL,
                ingredients_json TEXT NOT NULL,
                instructions_json TEXT NOT NULL,
                substitutions_json TEXT NOT NULL,
                nutrition_json TEXT NOT NULL,
                provenance_json TEXT NOT NULL,
                source_url TEXT,
                license TEXT,
                budget_status TEXT,
                budget_value REAL,
                content_checksum TEXT
            );
            CREATE TABLE recipe_ingredients (
                recipe_id TEXT NOT NULL,
                ingredient TEXT NOT NULL,
                normalized TEXT NOT NULL,
                FOREIGN KEY (recipe_id) REFERENCES recipes(id)
            );
            CREATE INDEX idx_recipe_cuisine ON recipes(cuisine);
            CREATE INDEX idx_recipe_category ON recipes(meal_category);
            CREATE INDEX idx_recipe_difficulty ON recipes(difficulty);
            CREATE INDEX idx_recipe_cook_time ON recipes(cook_time_minutes);
            CREATE INDEX idx_recipe_status ON recipes(review_status);
            CREATE INDEX idx_ingredient_normalized ON recipe_ingredients(normalized);
            CREATE VIRTUAL TABLE recipes_fts USING fts5(
                id UNINDEXED,
                name,
                ingredients,
                cuisine,
                meal_category,
                dietary_tags,
                allergens
            );
            """
        )
        indexed = 0
        skipped = 0
        for record in records:
            if record.get("review_status") not in statuses:
                skipped += 1
                continue
            if record.get("duplicate_of") or record.get("quarantined"):
                skipped += 1
                continue
            provenance = record.get("provenance") or {}
            cost = record.get("cost") or {}
            ingredients = record.get("ingredients") or []
            dietary = record.get("dietary_tags") or []
            allergens = record.get("allergens") or []
            con.execute(
                "INSERT INTO recipes VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                (
                    record["id"],
                    record["name"],
                    record.get("description"),
                    record.get("cuisine"),
                    record.get("meal_category"),
                    record.get("prep_time_minutes"),
                    record.get("cook_time_minutes"),
                    record.get("difficulty"),
                    record.get("servings"),
                    record.get("review_status"),
                    json.dumps(dietary, ensure_ascii=False),
                    json.dumps(allergens, ensure_ascii=False),
                    json.dumps(ingredients, ensure_ascii=False),
                    json.dumps(record.get("instructions") or [], ensure_ascii=False),
                    json.dumps(record.get("substitutions") or [], ensure_ascii=False),
                    json.dumps(record.get("nutrition") or {"status": "unavailable"}, ensure_ascii=False),
                    json.dumps(provenance, ensure_ascii=False),
                    provenance.get("source_url"),
                    provenance.get("license"),
                    cost.get("status"),
                    cost.get("value"),
                    record.get("content_checksum"),
                ),
            )
            for ingredient in ingredients:
                item = str(ingredient.get("item") or "")
                con.execute(
                    "INSERT INTO recipe_ingredients VALUES (?,?,?)",
                    (record["id"], item, _normalise(item)),
                )
            con.execute(
                "INSERT INTO recipes_fts VALUES (?,?,?,?,?,?,?)",
                (
                    record["id"],
                    record["name"],
                    " ".join(str(item.get("item") or "") for item in ingredients),
                    record.get("cuisine") or "",
                    record.get("meal_category") or "",
                    " ".join(dietary),
                    " ".join(allergens),
                ),
            )
            indexed += 1
        con.commit()
        return {"indexed": indexed, "skipped": skipped}
    finally:
        con.close()


class RecipeRetrieval:
    def __init__(self, db_path: Path = DEFAULT_DB):
        if not db_path.exists():
            raise FileNotFoundError(f"Retrieval index not found: {db_path}")
        self.db_path = db_path

    def _connect(self) -> sqlite3.Connection:
        con = sqlite3.connect(self.db_path)
        con.row_factory = sqlite3.Row
        return con

    def search(
        self,
        query: str | None = None,
        cuisine: str | None = None,
        meal_category: str | None = None,
        dietary: list[str] | None = None,
        exclude_allergens: list[str] | None = None,
        max_cook_time: float | None = None,
        difficulty: str | None = None,
        pantry: list[str] | None = None,
        budget_max: float | None = None,
        limit: int = 10,
        offset: int = 0,
    ) -> dict[str, Any]:
        limit = max(1, min(int(limit), 50))
        offset = max(0, int(offset))
        clauses = ["r.review_status = 'ACCEPTED'"]
        params: list[Any] = []
        if cuisine:
            clauses.append("r.cuisine = ?")
            params.append(cuisine)
        if meal_category:
            clauses.append("r.meal_category = ?")
            params.append(meal_category)
        if difficulty:
            clauses.append("r.difficulty = ?")
            params.append(difficulty)
        if max_cook_time is not None:
            clauses.append("(r.cook_time_minutes IS NOT NULL AND r.cook_time_minutes <= ?)")
            params.append(max_cook_time)
        for tag in dietary or []:
            clauses.append("r.dietary_tags LIKE ?")
            params.append(f'%"{tag}"%')
        for allergen in exclude_allergens or []:
            clauses.append("r.allergens NOT LIKE ?")
            params.append(f'%"{allergen}"%')
        if budget_max is not None:
            clauses.append("r.budget_status = 'calculated' AND r.budget_value <= ?")
            params.append(budget_max)
        pantry_terms = [_normalise(item) for item in (pantry or []) if _normalise(item)]
        for term in pantry_terms:
            clauses.append(
                "EXISTS (SELECT 1 FROM recipe_ingredients ri WHERE ri.recipe_id = r.id AND ri.normalized LIKE ?)"
            )
            params.append(f"%{term}%")

        from_clause = "recipes r"
        order = "r.name ASC"
        select_params: list[Any] = []
        if query:
            fts = _fts_query(query)
            if fts:
                from_clause = "recipes_fts f JOIN recipes r ON r.id = f.id"
                clauses.append("recipes_fts MATCH ?")
                select_params.append(fts)
                order = "bm25(recipes_fts), r.name ASC"
        where = " AND ".join(f"({clause})" for clause in clauses)
        with self._connect() as con:
            total = con.execute(
                f"SELECT COUNT(*) FROM {from_clause} WHERE {where}", select_params + params
            ).fetchone()[0]
            rows = con.execute(
                f"SELECT r.* FROM {from_clause} WHERE {where} ORDER BY {order} LIMIT ? OFFSET ?",
                select_params + params + [limit, offset],
            ).fetchall()
            results = [self._row_to_result(row) for row in rows]
        return {
            "total": total,
            "limit": limit,
            "offset": offset,
            "hasMore": offset + len(results) < total,
            "results": results,
            "filters": {
                "query": query,
                "cuisine": cuisine,
                "meal_category": meal_category,
                "dietary": dietary or [],
                "exclude_allergens": exclude_allergens or [],
                "max_cook_time": max_cook_time,
                "difficulty": difficulty,
                "pantry": pantry or [],
                "budget_max": budget_max,
                "budget_filter_applied": False if budget_max is None else True,
            },
        }

    def get(self, recipe_id: str) -> dict[str, Any] | None:
        with self._connect() as con:
            row = con.execute(
                "SELECT * FROM recipes WHERE id = ? AND review_status = 'ACCEPTED'", (recipe_id,)
            ).fetchone()
        return self._row_to_result(row) if row else None

    def stats(self) -> dict[str, Any]:
        with self._connect() as con:
            count = con.execute("SELECT COUNT(*) FROM recipes WHERE review_status = 'ACCEPTED'").fetchone()[0]
            cuisines = con.execute(
                "SELECT cuisine, COUNT(*) FROM recipes WHERE review_status = 'ACCEPTED' GROUP BY cuisine ORDER BY COUNT(*) DESC"
            ).fetchall()
            categories = con.execute(
                "SELECT meal_category, COUNT(*) FROM recipes WHERE review_status = 'ACCEPTED' GROUP BY meal_category ORDER BY COUNT(*) DESC"
            ).fetchall()
        return {
            "indexedRecipes": count,
            "cuisines": {row[0]: row[1] for row in cuisines},
            "categories": {row[0]: row[1] for row in categories},
        }

    @staticmethod
    def _row_to_result(row: sqlite3.Row) -> dict[str, Any]:
        provenance = json.loads(row["provenance_json"])
        return {
            "id": row["id"],
            "name": row["name"],
            "description": row["description"],
            "cuisine": row["cuisine"],
            "meal_category": row["meal_category"],
            "prep_time_minutes": row["prep_time_minutes"],
            "cook_time_minutes": row["cook_time_minutes"],
            "difficulty": row["difficulty"],
            "servings": row["servings"],
            "ingredients": json.loads(row["ingredients_json"]),
            "instructions": json.loads(row["instructions_json"]),
            "substitutions": json.loads(row["substitutions_json"]),
            "nutrition": json.loads(row["nutrition_json"]),
            "dietary_tags": json.loads(row["dietary_tags"]),
            "allergens": json.loads(row["allergens"]),
            "review_status": row["review_status"],
            "provenance": provenance,
            "source_url": row["source_url"],
            "license": row["license"],
            "content_checksum": row["content_checksum"],
        }


def read_jsonl(path: Path) -> list[dict[str, Any]]:
    return [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines() if line.strip()]


def main() -> None:
    import argparse

    parser = argparse.ArgumentParser()
    parser.add_argument("--records", default=str(DEFAULT_ACCEPTED))
    parser.add_argument("--db", default=str(DEFAULT_DB))
    args = parser.parse_args()
    print(json.dumps(build_index(read_jsonl(Path(args.records)), Path(args.db)), indent=2))


if __name__ == "__main__":
    main()
