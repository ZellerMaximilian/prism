---
icon: 🗄️
tags: [databases, exam]
---
## Example

- Two tables in [[ER model|third normal form]], ready to try out right here:

```sql
CREATE TABLE customer(id INTEGER PRIMARY KEY, name TEXT);
CREATE TABLE purchase(id INTEGER PRIMARY KEY, customer INTEGER REFERENCES customer, amount REAL);
INSERT INTO customer VALUES (1, 'Ada'), (2, 'Edgar'), (3, 'Grace');
INSERT INTO purchase(customer, amount) VALUES (1, 42.5), (1, 17), (2, 99.9);
```

```sql
SELECT name, COUNT(p.id) AS purchases, COALESCE(SUM(amount), 0) AS total
FROM customer c LEFT JOIN purchase p ON p.customer = c.id
GROUP BY c.id ORDER BY total DESC;
```

## Flashcards

- When is a relation in first normal form? :: When all attributes are atomic.
- What does second normal form rule out? :: A non-key attribute that depends on only part of the key.
- Third normal form rules out {{transitive}} dependencies on the key.
