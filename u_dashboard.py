"""Matplotlib presentation and playback for the interactive floor-plan views."""

import argparse
from itertools import chain, repeat
from pathlib import Path

import matplotlib.pyplot as plt
import numpy as np
from matplotlib.animation import FFMpegWriter, FuncAnimation, PillowWriter
from matplotlib.patches import Rectangle

from o_optimizer import METHODS
from u_flow_view import DOOR, ENTRY, FLOW, INK, MONO, MUTED, FloorScene
from u_loader import ULoader

BG = "#09131f"
PANEL = "#101e2c"
RULE = "#263a4b"


def playback_args(description, *, debug=False):
    parser = argparse.ArgumentParser(description=description)
    parser.add_argument(
        "--case",
        dest="case_id",
        type=int,
        default=0,
        choices=ULoader.load_config().case_ids(),
        help="Zero-based case ID",
    )
    parser.add_argument(
        "--iterations", type=int, help="Override the configured step count"
    )
    parser.add_argument("--fps", type=int, default=10 if debug else 20)
    output = parser.add_mutually_exclusive_group()
    output.add_argument(
        "--save",
        type=Path,
        dest="output",
        help="Save PNG, MP4 or GIF instead of opening a window",
    )
    if debug:
        output.add_argument(
            "--show",
            action="store_true",
            help="Open the inspector instead of saving a GIF",
        )
        parser.add_argument(
            "--labels",
            choices=("all", "edges", "faces", "vertices"),
            default="all",
        )
    else:
        parser.add_argument("--method", choices=METHODS)
        parser.add_argument("--learning-rate", type=float)
        parser.add_argument("--difference-step", type=float)
        camera = parser.add_mutually_exclusive_group()
        camera.add_argument(
            "--flat", action="store_true", help="Start in top view"
        )
        camera.add_argument(
            "--orbit",
            action="store_true",
            help="Ease the camera around the plan during optimization",
        )
        parser.add_argument(
            "--mesh", action="store_true", help="Show triangulation"
        )
    args = parser.parse_args()
    if args.fps < 1 or (args.iterations is not None and args.iterations < 1):
        parser.error("FPS and iteration count must be positive")
    return vars(args)


class Dashboard:
    def __init__(
        self,
        system,
        config,
        optimizer=None,
        *,
        flat=False,
        mesh=False,
        orbit=False,
    ):
        self.optimizer = optimizer
        self.system = system
        self.config = config
        self.paused = False
        self.finished = False
        self.tick = 0
        self.interactive = False
        self.orbit = orbit
        self.drag = None
        self.fig = plt.figure(figsize=(14.4, 8.1), dpi=100, facecolor=BG)
        self.fig.canvas.manager.set_window_title("FlowPortals")
        self.ui = self.fig.add_axes([0, 0, 1, 1])
        self.ui.set(xlim=(0, 1440), ylim=(810, 0))
        self.ui.set_axis_off()
        plan = self.fig.add_axes([0, 72 / 810, 1000 / 1440, 650 / 810])
        self.scene = FloorScene(
            plan,
            system,
            optimizer.samples if optimizer else [],
            flat=flat,
            mesh=mesh,
            debug=optimizer is None,
        )
        self._header()
        self._sidebar()
        self._legend()

    def text(
        self,
        x,
        y,
        value,
        size=10,
        color=INK,
        *,
        bold=False,
        mono=False,
        right=False,
    ):
        return self.ui.text(
            x,
            y,
            value,
            color=color,
            fontsize=size,
            va="center",
            ha="right" if right else "left",
            family=MONO if mono else "DejaVu Sans",
            weight="bold" if bold else "normal",
        )

    def line(self, x1, y1, x2, y2, color=RULE, width=1):
        return self.ui.plot(
            [x1, x2], [y1, y2], color=color, lw=width, solid_capstyle="round"
        )[0]

    def _header(self):
        self.ui.add_patch(
            Rectangle((1000, 88), 440, 722, facecolor=PANEL, ec="none")
        )
        self.line(0, 88, 1440, 88)
        self.line(1000, 88, 1000, 810)
        for i, color in enumerate(("#236280", "#24a6a5", FLOW)):
            x, y = 44 + 8 * i, 34 + 4 * i
            self.ui.plot(
                [x, x, x + 20, x + 20],
                [y + 23, y, y - 9, y + 14],
                lw=2.8,
                color=color,
                solid_joinstyle="round",
                solid_capstyle="round",
            )
        self.text(96, 44, "FlowPortals", 18, bold=True)
        self.line(280, 30, 280, 58)
        self.text(
            306,
            45,
            "Door placement" if self.optimizer else "Geometry inspector",
            13,
            MUTED,
        )
        self.text(
            954, 45, self.config.file_name, 11, INK, mono=True, right=True
        )
        self.status_dot = self.ui.scatter(1050, 45, color=FLOW, s=45)
        self.status = self.text(1068, 45, "", 10, FLOW, mono=True, bold=True)
        self.view_name = self.text(
            1394, 45, "", 10, MUTED, mono=True, right=True
        )

    def _sidebar(self):
        self.text(
            1046,
            138,
            "BEST LOSS" if self.optimizer else "VISIBLE LABELS",
            10,
            MUTED,
            mono=True,
        )
        self.hero = self.text(1042, 198, "", 40, INK, bold=True)
        self.delta = self.text(1048, 254, "", 12, FLOW, bold=True)
        self.line(1046, 297, 1394, 297)
        if self.optimizer:
            self.text(1046, 338, "Convergence", 14, bold=True)
            self.line(1249, 338, 1262, 338, "#7897b2", 1.6)
            self.text(1269, 338, "Current", 9, MUTED)
            self.line(1338, 338, 1351, 338, FLOW, 1.6)
            self.text(1358, 338, "Best", 9, MUTED)
            self.chart = self.fig.add_axes(
                [1046 / 1440, 301 / 810, 348 / 1440, 132 / 810]
            )
            self.chart.set_axis_off()
            self.chart.set_xlim(0, max(1, self.config.iterations))
            self.history = np.full(self.config.iterations + 1, np.nan)
            (self.trace,) = self.chart.plot([], [], lw=1.4, color="#7897b2")
            (self.record,) = self.chart.plot([], [], lw=2.1, color=FLOW)
            (self.tip,) = self.chart.plot(
                [], [], "o", color=FLOW, markersize=5, clip_on=False
            )
            for y in (0, 0.33, 0.66, 1):
                self.chart.plot(
                    [0, 1],
                    [y, y],
                    color=RULE,
                    lw=0.8,
                    ls=(0, (3, 4)),
                    transform=self.chart.transAxes,
                    zorder=0,
                )
            self.text(1046, 553, "CURRENT", 9, MUTED, mono=True)
            self.text(1394, 553, "INITIAL", 9, MUTED, mono=True, right=True)
            self.current = self.text(1046, 583, "", 15, INK, mono=True)
            self.initial = self.text(
                1394, 583, "", 15, INK, mono=True, right=True
            )
        else:
            self.text(1046, 338, "Geometry index", 14, bold=True)
            self.counts = []
            for i, (name, color) in enumerate(
                [("Vertices", DOOR), ("Half-edges", INK), ("Faces", FLOW)]
            ):
                y = 396 + i * 64
                self.text(1046, y, name, 12, color)
                self.counts.append(
                    self.text(1394, y, "", 14, mono=True, right=True)
                )
            self.text(1046, 583, "Edge pairs show both directions.", 10, MUTED)
        self.line(1046, 626, 1394, 626)
        self.text(1046, 673, "ITERATION", 10, MUTED, mono=True)
        self.counter = self.text(1394, 673, "", 12, INK, mono=True, right=True)
        self.line(1046, 705, 1394, 705, RULE, 4)
        self.progress = self.line(1046, 705, 1046, 705, FLOW, 4)
        n_doors = sum(
            d.need_optimization for d in self.system.ecs.doors.values()
        )
        self.text(1046, 762, f"{len(self.system.fp.rooms)} rooms", 11, MUTED)
        self.text(
            1394,
            762,
            f"{n_doors} interior door{'s' if n_doors != 1 else ''}",
            11,
            MUTED,
            right=True,
        )

    def _legend(self):
        self.line(0, 738, 1000, 738)
        self.line(47, 773, 68, 773, DOOR, 3.8)
        self.text(84, 773, "Interior door", 11)
        self.ui.scatter(227, 773, c=ENTRY, s=55, marker="D")
        self.text(246, 773, "Entrance", 11)
        self.line(363, 773, 387, 773, FLOW, 1.6)
        self.ui.scatter(387, 773, color=FLOW, s=24)
        self.flow_label = self.text(403, 773, "", 11)
        self.hint = self.text(964, 773, "", 9, MUTED, right=True, mono=True)
        self.fonts = {label: label.get_fontsize() for label in self.ui.texts}

    def _scores(self):
        opt = self.optimizer
        if not self.finished:
            self.history[opt.steps] = opt.prev_score
        scores = self.history[: opt.steps + 1]
        self.current.set_text(f"{opt.prev_score:.4f}")
        self.initial.set_text(f"{scores[0]:.4f}")
        self.hero.set_text(f"{opt.best_score:.4f}")
        if np.isfinite(scores[0]) and scores[0] > 0:
            gain = 100 * (1 - opt.best_score / scores[0])
            self.delta.set_text(
                f"{gain:.2f}% lower than initial"
                if gain
                else "Initial placement"
            )
        else:
            self.delta.set_text(
                "Check route connectivity"
                if not np.isfinite(opt.best_score)
                else ""
            )
        finite = scores[np.isfinite(scores)]
        if finite.size:
            margin = max(0.001, np.ptp(finite) * 0.12)
            self.chart.set_ylim(finite.min() - margin, finite.max() + margin)
            self.trace.set_data(range(len(scores)), scores)
            self.record.set_data(
                range(len(scores)), np.minimum.accumulate(scores)
            )
            self.tip.set_data([opt.steps], [opt.best_score])

    def draw(self, iteration):
        total = self.config.iterations
        step = total if iteration is None else iteration
        # During the final hold only the particles advance, never the solver.
        self.tick = self.tick + 1 if self.finished else step
        self.finished = iteration is None
        if self.orbit:
            angle = -17 + 10 * np.cos(np.pi * step / max(1, total))
            self.scene.set_projection(False, angle)
        self.scene.draw(self.tick)
        self.counter.set_text(f"{step:03d} / {total:03d}")
        self.progress.set_xdata([1046, 1046 + 348 * step / max(1, total)])
        if self.optimizer:
            self._scores()
        else:
            layout = self.system.fp
            self.delta.set_text("Door movement study")
            for artist, group in zip(
                self.counts, (layout.verts, layout.edges, layout.faces)
            ):
                artist.set_text(str(len(group)))
        self._state()
        return (self.fig,)

    def _state(self):
        status = "OPTIMIZING" if self.optimizer else "INSPECTING"
        if self.finished:
            status = "BEST RESTORED" if self.optimizer else "COMPLETE"
        elif self.paused:
            status = "PAUSED"
        accent = DOOR if self.paused else FLOW
        self.status.set(text=status, color=accent)
        self.status_dot.set_color(accent)
        self.view_name.set_text(
            "TOP VIEW" if self.scene.flat else "AXONOMETRIC"
        )
        if self.optimizer:
            self.flow_label.set_text(
                "Walking routes" if self.scene.flow else "Routes off"
            )
        else:
            self.hero.set_text(self.scene.id_mode)
            self.flow_label.set_text("Face IDs")
        if self.interactive:
            hints = [] if self.scene.flat else ["DRAG rotate"]
            if not self.finished:
                hints.append("SPACE resume" if self.paused else "SPACE pause")
            hints.extend(
                ["D view", "M mesh", "T flow" if self.optimizer else "I IDs"]
            )
            self.hint.set_text("   ".join(hints))

    def _resize(self, event):
        ratio = min(self.fig.get_size_inches() / [14.4, 8.1])
        for text, size in self.fonts.items():
            text.set_fontsize(size * ratio)
        self.scene.label_size = 8 * ratio
        for text in self.scene.labels:
            text.set_fontsize(self.scene.label_size)

    def _press(self, event):
        if (
            event.button == 1
            and event.inaxes is self.scene.ax
            and not self.scene.flat
        ):
            self.orbit = False
            self.drag = event.xdata, self.scene.angle

    def _rotate(self, event):
        if self.drag is not None and event.inaxes is self.scene.ax:
            start, angle = self.drag
            self.scene.set_projection(False, angle + (event.xdata - start) / 3)
            self.scene.draw(self.tick)
            self.fig.canvas.draw_idle()

    def _release(self, event):
        self.drag = None

    def _key(self, event):
        if event.key == " " and not self.finished:
            self.paused = not self.paused
            if self.paused:
                self.animation.pause()
            else:
                self.animation.resume()
        elif event.key == "d":
            self.orbit = False
            self.drag = None
            self.scene.set_projection(not self.scene.flat, self.scene.angle)
        elif event.key == "m":
            self.scene.mesh = not self.scene.mesh
        elif event.key == "t" and self.optimizer:
            self.scene.flow = not self.scene.flow
        elif event.key == "i" and not self.optimizer:
            self.scene.cycle_ids()
        else:
            return
        self.scene.draw(self.tick)
        self._state()
        self.fig.canvas.draw_idle()

    def play(self, frames, *, output=None, fps=20):
        """Only consuming frames advances the simulation, never a redraw."""
        if output is not None:
            try:
                return self._export(frames, Path(output), fps)
            finally:
                plt.close(self.fig)
        self.interactive = True
        for event, callback in [
            ("key_press_event", self._key),
            ("resize_event", self._resize),
            ("button_press_event", self._press),
            ("motion_notify_event", self._rotate),
            ("button_release_event", self._release),
        ]:
            self.fig.canvas.mpl_connect(event, callback)
        self.animation = self._animation(frames, fps)
        plt.show()
        return self.animation

    def _animation(self, frames, fps):
        return FuncAnimation(
            self.fig,
            self.draw,
            frames=frames,
            init_func=lambda: (),
            interval=1000 / fps,
            repeat=False,
            cache_frame_data=False,
        )

    def _export(self, frames, path, fps):
        suffix = path.suffix.lower()
        if suffix not in {".png", ".gif", ".mp4"}:
            raise ValueError("Choose .png, .gif or .mp4 output")
        if suffix == ".mp4" and not FFMpegWriter.isAvailable():
            raise RuntimeError(
                "MP4 requires FFmpeg. Install it or use .gif instead."
            )
        path.parent.mkdir(exist_ok=True, parents=True)
        self.hint.set_text(
            f"SEED {self.config.random_seed:02d}"
            + (
                f"   /   {self.config.sample_size} SAMPLES"
                if self.optimizer
                else ""
            )
        )
        if suffix == ".png":
            # Collect the scores but render only the restored final geometry.
            for iteration in frames:
                if self.optimizer and iteration is not None:
                    self.history[iteration] = self.optimizer.prev_score
            self.draw(None)
            self.fig.savefig(path, dpi=150)
        else:
            # Leave the final placement on screen while the traffic keeps moving.
            movie = self._animation(chain(frames, repeat(None, fps)), fps)
            if suffix == ".gif":
                movie.save(path, writer=PillowWriter(fps=fps), dpi=65)
            else:
                writer = FFMpegWriter(
                    fps=fps,
                    codec="h264",
                    extra_args=["-crf", "17", "-movflags", "+faststart"],
                )
                movie.save(path, writer=writer, dpi=100)
        return path
