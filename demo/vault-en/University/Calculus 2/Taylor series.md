---
icon: 📈
tags: [calculus, exam]
---
## Idea

- A smooth function is approximated around a point $a$ by a polynomial.
    - Its value and the first $n$ derivatives agree at $a$.
    - Builds on the [[Chain rule]], see [[Taylor series script.pdf#p1|p. 1]].

$$
T_n f(x; a) = \sum_{k=0}^{n} \frac{f^{(k)}(a)}{k!}\,(x-a)^k
$$

## Try it out

```python
import numpy as np, matplotlib.pyplot as plt
from math import factorial
n = slider("n", 1, 15, step=2, value=5)
x = np.linspace(-7, 7, 400)
t = sum((-1)**k * x**(2*k+1) / factorial(2*k+1) for k in range((n+1)//2))
plt.figure(figsize=(7, 2.8))
plt.plot(x, np.sin(x), label="sin(x)")
plt.plot(x, t, "--", label=f"Taylor polynomial, degree {n}")
plt.ylim(-2, 2); plt.legend(loc="upper right"); plt.show()
```

## Remainder

> [!theorem] Lagrange remainder
> If $f$ is $n+1$ times differentiable, there is a $\xi$ between $a$ and $x$ with $f(x) = T_n f(x; a) + R_n(x)$ and

$$
R_n(x) = \frac{f^{(n+1)}(\xi)}{(n+1)!}\,(x-a)^{n+1}
$$

> [!tip] For the exam
> Bound $|f^{(n+1)}|$ on the whole interval first, then plug in $x$.

## Flashcards

### Taylor series

- What is the $k$-th term of the Taylor series around $a$? :: $\frac{f^{(k)}(a)}{k!}(x-a)^k$
- What does the Lagrange remainder tell you? :: How large the error of the Taylor polynomial can be at most.
- The Taylor series of $e^x$ around $0$ is {{$\sum_{k=0}^\infty \frac{x^k}{k!}$}}.
- The series of $\sin x$ only has {{odd}} powers.
- Maclaurin series ;; Taylor series around the point $a = 0$
