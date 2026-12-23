"""
Loads the configuration file for the optimizer and the case.
All the configuration files are stored in a TOML file.
"""

import tomllib
from pathlib import Path

from o_optimizer import DEFAULT_DIFFERENCE, DEFAULT_RATE
from u_obj_loader import UObjData, UObjLoader

DEFAULT_CONFIG = Path(__file__).with_name("configs.toml")


class UConfig:
    def __init__(self, case_config, optimizer_config):
        self.method = optimizer_config.get("method", "mcmc")
        self.learning_rate = optimizer_config.get("learning_rate", DEFAULT_RATE)
        self.difference_step = optimizer_config.get(
            "difference_step", DEFAULT_DIFFERENCE
        )
        self.random_seed = optimizer_config["random_seed"]
        self.sample_size = optimizer_config["sample_size"]
        self.iterations = optimizer_config["iterations"]
        self.temperature = optimizer_config["temperature"]
        self.sigma = optimizer_config["sigma"]
        self.sigma_decay = optimizer_config.get("sigma_decay", 1.0)

        # Case-specific
        self.file_name = case_config["file_name"]
        self.path = case_config["obj_path"] + case_config["file_name"] + ".obj"
        self.doors = case_config["doors"]  # [room_i, room_j, *door_length]
        self.initial_edges = case_config.get(
            "initial_edges", [None] * len(self.doors)
        )
        self.front_door = case_config["front_door"]  # edge_i, ratio(pos)


class ULoader:
    __config = None

    @classmethod
    def load_config(cls, config_path=DEFAULT_CONFIG):
        with open(config_path, "rb") as f:
            cls.__config = tomllib.load(f)
        return cls

    @classmethod
    def case_ids(cls):
        if cls.__config is None:
            raise RuntimeError("Call ULoader.load_config() first")
        return range(len(cls.__config["cases"]))

    @classmethod
    def get_config_and_obj(cls, case_id) -> tuple[UConfig, UObjData]:
        config = cls.get_config(case_id)
        return config, UObjLoader.load(config.path)

    @classmethod
    def get_obj(cls, case_id) -> UObjData:
        return UObjLoader.load(cls.get_config(case_id).path)

    @classmethod
    def get_config(cls, case_id) -> UConfig:
        if cls.__config is None:
            raise RuntimeError(
                "Configuration not loaded. Call ULoader.load_config() first."
            )
        case_config = cls.__config["cases"][case_id]
        return UConfig(case_config, cls.__config["optimizer"])


if __name__ == "__main__":
    config = ULoader.load_config().get_config(0)
    print(config.random_seed)
    print(config.sample_size)
    print(config.iterations)
    print(config.temperature)
    print(config.path)
