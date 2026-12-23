import math

import numpy as np


class MHOptimizer:
    """Metropolis-Hastings optimizer with an optional cooling schedule."""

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
        rng=np.random
    ):
        if T <= 0 or not 0 < cooling <= 1:
            raise ValueError(
                "Temperature must be positive and cooling in (0, 1]"
            )
        self.system = system
        self.layout = layout
        self.f = f
        self.initial_temperature = self.T = T
        if not 0 < sigma_decay <= 1:
            raise ValueError("sigma_decay must be in (0, 1]")
        self.cooling = cooling
        self.sigma_decay = sigma_decay
        self.steps = 0
        self.rng = rng
        self.samples = samples
        self.has_started = False
        self.losses = []
        self.prev_score = None
        self.best_score = None
        self.best_edge, self.best_ratio = None, None

    def init(self):
        self.T = self.initial_temperature
        self.steps = 0
        self.losses = []
        self.prev_score = self.f(self.layout, self.samples)
        self._record_best(self.prev_score)
        self.has_started = True

    def step(self, sigma=0.1):
        if not self.has_started:
            raise RuntimeError("Call init() before taking an optimization step")
        # Explore at the initial scale, then refine as the run progresses.
        self.system.propose(sigma=sigma * self.sigma_decay**self.steps)
        try:
            score = self.f(self.layout, self.samples)
        except Exception:
            self.system.reject()
            raise

        delta = score - self.prev_score
        # Clamp improvements to probability one without overflowing exp().
        probability = 1.0 if delta <= 0 else math.exp(-delta / self.T)
        if self.rng.random() < probability:
            self.prev_score = score
            self.losses.append(score)
            if score < self.best_score:
                self._record_best(score)
        else:
            self.system.reject()
        self.T *= self.cooling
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
