---
icon: 📈
tags: [analysis, klausur]
---
## Idee

- Eine glatte Funktion wird um einen Punkt $a$ durch ein Polynom angenähert.
    - Funktionswert und die ersten $n$ Ableitungen stimmen in $a$ überein.
    - Baut auf der [[Kettenregel]] auf, siehe [[Skript Taylorreihen.pdf#p1|S. 1]].

$$
T_n f(x; a) = \sum_{k=0}^{n} \frac{f^{(k)}(a)}{k!}\,(x-a)^k
$$

## Ausprobieren

```python
import numpy as np, matplotlib.pyplot as plt
from math import factorial
n = slider("n", 1, 15, step=2, value=5)
x = np.linspace(-7, 7, 400)
t = sum((-1)**k * x**(2*k+1) / factorial(2*k+1) for k in range((n+1)//2))
plt.figure(figsize=(7, 2.8))
plt.plot(x, np.sin(x), label="sin(x)")
plt.plot(x, t, "--", label=f"Taylorpolynom, Grad {n}")
plt.ylim(-2, 2); plt.legend(loc="upper right"); plt.show()
```

## Restglied

> [!satz] Restglied nach Lagrange
> Ist $f$ $(n+1)$-mal differenzierbar, gibt es ein $\xi$ zwischen $a$ und $x$ mit $f(x) = T_n f(x; a) + R_n(x)$ und

$$
R_n(x) = \frac{f^{(n+1)}(\xi)}{(n+1)!}\,(x-a)^{n+1}
$$

> [!tipp] Für die Klausur
> Erst $|f^{(n+1)}|$ auf dem ganzen Intervall abschätzen, dann $x$ einsetzen.

## Karteikarten

### Taylorreihen

- Wie lautet das $k$-te Glied der Taylorreihe um $a$? :: $\frac{f^{(k)}(a)}{k!}(x-a)^k$
- Was sagt das Restglied nach Lagrange aus? :: Wie groß der Fehler des Taylorpolynoms höchstens ist.
- Die Taylorreihe von $e^x$ um $0$ ist {{$\sum_{k=0}^\infty \frac{x^k}{k!}$}}.
- In der Reihe von $\sin x$ kommen nur {{ungerade}} Potenzen vor.
- Maclaurin-Reihe ;; Taylorreihe um den Punkt $a = 0$
