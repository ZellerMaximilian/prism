---
icon: 🗄️
tags: [datenbanken, klausur]
---
## Beispiel

- Eine Tabelle in [[ER-Modell|dritter Normalform]], zum Ausprobieren direkt hier:

```sql
CREATE TABLE kunde(id INTEGER PRIMARY KEY, name TEXT);
CREATE TABLE bestellung(id INTEGER PRIMARY KEY, kunde INTEGER REFERENCES kunde, betrag REAL);
INSERT INTO kunde VALUES (1, 'Ada'), (2, 'Edgar'), (3, 'Grace');
INSERT INTO bestellung(kunde, betrag) VALUES (1, 42.5), (1, 17), (2, 99.9);
```

```sql
SELECT name, COUNT(b.id) AS bestellungen, COALESCE(SUM(betrag), 0) AS summe
FROM kunde k LEFT JOIN bestellung b ON b.kunde = k.id
GROUP BY k.id ORDER BY summe DESC;
```

## Karteikarten

- Wann ist eine Relation in erster Normalform? :: Wenn alle Attribute atomar sind.
- Was verbietet die zweite Normalform? :: Dass ein Nichtschlüsselattribut nur von einem Teil des Schlüssels abhängt.
- Die dritte Normalform verbietet {{transitive}} Abhängigkeiten vom Schlüssel.
