import math

import numpy as np

METHODS = ("mcmc", "gd", "adam")
DEFAULT_RATE = 0.02
DEFAULT_DIFFERENCE = 0.001


class _Optimizer:
    """Common run lifecycle. Only accepted updates enter the score history."""

    def __init__(self, layout, system, f, samples, sigma_decay):
        if not 0 < sigma_decay <= 1:
            raise ValueError("sigma_decay must be in (0, 1]")
        self.system = system
        self.layout = layout
        self.f = f
        self.samples = samples
        self.sigma_decay = sigma_decay
        self.steps = self.evaluations = 0
        self.has_started = False
        self.losses = []
        self.prev_score = self.best_score = None
        self.best_edge, self.best_ratio = None, None

    def _score(self):
        self.evaluations += 1
        return self.f(self.layout, self.samples)

    def init(self):
        self.steps = self.evaluations = 0
        self.losses = []
        self.prev_score = self._score()
        self._record_best(self.prev_score)
        self.has_started = True

    def step(self, sigma=0.1):
        """Take one update. The proposal scale sigma is only used by MCMC."""
        if not self.has_started:
            raise RuntimeError("Call init() before taking an optimization step")
        score = self._trial(sigma)
        if score is not None:
            self.prev_score = score
            self.losses.append(score)
            if score < self.best_score:
                self._record_best(score)
        self.steps += 1

    def end(self):
        if not self.has_started:
            raise RuntimeError("Optimizer has not started")
        self.system.load_manually(self.best_edge, self.best_ratio)
        self.prev_score = self.best_score
        self.has_started = False

    def run(self, num_steps, sigma=0.1):
        """Run headlessly, continuing an initialized run if present."""
        if not self.has_started:
            self.init()
        for _ in range(num_steps):
            self.step(sigma=sigma)
        self.end()
        return self.best_score

    def _record_best(self, score):
        self.best_edge, self.best_ratio = self.system.get_states()
        self.best_score = score


class MHOptimizer(_Optimizer):
    """Metropolis-Hastings optimizer with an optional cooling schedule."""

    method = "mcmc"

    def __init__(
        self,
        layout,
        system,
        f,
        T,
        samples,
        *,
        cooling=0.99,
        sigma_decay=1.0,
        rng=np.random,
    ):
        if T <= 0 or not 0 < cooling <= 1:
            raise ValueError(
                "Temperature must be positive and cooling in (0, 1]"
            )
        super().__init__(layout, system, f, samples, sigma_decay)
        self.initial_temperature = self.T = T
        self.cooling = cooling
        self.rng = rng

    def init(self):
        self.T = self.initial_temperature
        super().init()

    def _trial(self, sigma):
        self.system.propose(sigma=sigma * self.sigma_decay**self.steps)
        try:
            score = self._score()
        except Exception:
            self.system.reject()
            raise
        delta = score - self.prev_score
        probability = 1.0 if delta <= 0 else math.exp(-delta / self.T)
        accepted = self.rng.random() < probability
        self.T *= self.cooling
        if accepted:
            return score
        self.system.reject()
        return None


class GradientOptimizer(_Optimizer):
    """Projected GD or Adam on distances along the current wall segments."""

    def __init__(
        self,
        layout,
        system,
        f,
        samples,
        *,
        method="gd",
        learning_rate=DEFAULT_RATE,
        difference_step=DEFAULT_DIFFERENCE,
        sigma_decay=1.0,
    ):
        super().__init__(layout, system, f, samples, sigma_decay)
        if method not in ("gd", "adam"):
            raise ValueError(f"Unknown gradient method: {method}")
        for name, value in (
            ("learning_rate", learning_rate),
            ("difference_step", difference_step),
        ):
            if not math.isfinite(value) or value <= 0:
                raise ValueError(f"{name} must be finite and positive")
        self.method = method
        self.learning_rate = learning_rate
        self.difference_step = difference_step

    def init(self):
        super().init()
        if not math.isfinite(self.prev_score):
            self.has_started = False
            raise ValueError("Gradient search needs a feasible starting plan.")
        self.movable = [
            (i, door)
            for i, door in enumerate(self.system.ecs.doors.values())
            if door.need_optimization and door.is_active
        ]
        self.m = np.zeros(len(self.movable))
        self.v = np.zeros(len(self.movable))

    def _probe(self, door, delta):
        with self.system.probe(door, delta) as distance:
            if distance:
                score = self._score()
                if math.isfinite(score):
                    return distance, score
        # At a bound or an infeasible probe use a one-sided difference.
        return 0.0, self.prev_score

    def _gradient(self):
        gradient = np.zeros(len(self.movable))
        for k, (_, door) in enumerate(self.movable):
            left, a = self._probe(door, -self.difference_step)
            right, b = self._probe(door, self.difference_step)
            if right > left:
                gradient[k] = (b - a) / (right - left)
        return gradient

    def _trial(self, sigma):
        gradient = self._gradient()
        edges, ratios = self.system.get_states()
        accepted = False
        try:
            direction = gradient
            if self.method == "adam":
                t = self.steps + 1
                m = 0.9 * self.m + 0.1 * gradient
                v = 0.999 * self.v + 0.001 * gradient**2
                direction = (m / (1 - 0.9**t)) / (
                    np.sqrt(v / (1 - 0.999**t)) + 1e-8
                )
            rate = self.learning_rate * self.sigma_decay**self.steps
            candidate = ratios.copy()
            for delta, (i, door) in zip(direction, self.movable, strict=True):
                candidate[i] -= rate * delta / door.e_len
            self.system.load_manually(
                edges, self.system.project_ratios(candidate)
            )
            score = self._score()
            if self.method == "adam":
                self.m, self.v = m, v
            # Momentum can carry Adam uphill; end() still restores the best.
            accepted = math.isfinite(score) and (
                self.method == "adam" or score <= self.prev_score
            )
            return score if accepted else None
        finally:
            if not accepted:
                self.system.load_manually(edges, ratios)


def make_optimizer(
    layout,
    system,
    f,
    samples,
    *,
    method="mcmc",
    temperature=0.01,
    cooling=0.99,
    sigma_decay=1.0,
    learning_rate=DEFAULT_RATE,
    difference_step=DEFAULT_DIFFERENCE,
):
    if method == "mcmc":
        return MHOptimizer(
            layout,
            system,
            f,
            temperature,
            samples,
            cooling=cooling,
            sigma_decay=sigma_decay,
            rng=system.rng,
        )
    return GradientOptimizer(
        layout,
        system,
        f,
        samples,
        method=method,
        learning_rate=learning_rate,
        difference_step=difference_step,
        sigma_decay=sigma_decay,
    )
