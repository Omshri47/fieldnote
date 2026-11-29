import __main__
from pathlib import Path

from PIL import Image


class WeedDetector:
    def __init__(self, model_path):
        self.model_path = Path(model_path)
        self._model = None

    @property
    def is_available(self):
        return self.model_path.is_file()

    def _load_model(self):
        if self._model is None:
            if not self.is_available:
                raise FileNotFoundError(f"Weed model not found: {self.model_path}")
            try:
                import torch
                import torch.nn as nn
                import ultralytics.nn.tasks
                from ultralytics import YOLO
            except ImportError as error:
                raise RuntimeError(
                    "Install the dependencies in requirements.txt to run weed recognition."
                ) from error

            class SEBlock(nn.Module):
                def __init__(self, *args, **kwargs):
                    super().__init__()
                    channels = args[0] if args else 64
                    hidden = max(1, channels // 24)
                    self.pool = nn.AdaptiveAvgPool2d(1)
                    self.fc = nn.Sequential(
                        nn.Linear(channels, hidden, bias=False),
                        nn.ReLU(inplace=True),
                        nn.Linear(hidden, channels, bias=False),
                        nn.Sigmoid(),
                    )

                def forward(self, value):
                    batch, channels, _, _ = value.shape
                    weights = self.fc(self.pool(value).view(batch, channels))
                    return value * weights.view(batch, channels, 1, 1)

            class SwinTransformer(nn.Module):
                def __init__(self, *args, **kwargs):
                    super().__init__()
                    self.c1 = args[0]
                    if len(args) > 1:
                        raw_c2 = args[1]
                        self.c2 = raw_c2[0] if isinstance(raw_c2, list) else raw_c2
                    else:
                        self.c2 = self.c1
                    self.conv = nn.Conv2d(self.c1, self.c2, 1)
                    self.attn = nn.MultiheadAttention(
                        embed_dim=self.c2, num_heads=4, batch_first=True
                    )
                    self.norm = nn.LayerNorm(self.c2)

                def forward(self, value):
                    batch, _, height, width = value.shape
                    value = self.conv(value)
                    flattened = value.flatten(2).permute(0, 2, 1)
                    attended, _ = self.attn(flattened, flattened, flattened)
                    output = self.norm(flattened + attended)
                    return output.permute(0, 2, 1).reshape(
                        batch, self.c2, height, width
                    )

            for layer in (SEBlock, SwinTransformer):
                layer.__module__ = "__main__"
                layer.__qualname__ = layer.__name__
                setattr(__main__, layer.__name__, layer)
                setattr(ultralytics.nn.tasks, layer.__name__, layer)

            self._model = YOLO(str(self.model_path))
        return self._model

    def predict(self, image_path, confidence):
        results = self._load_model().predict(
            source=str(image_path), conf=confidence, verbose=False
        )
        result = results[0]
        detections = []
        for box in result.boxes:
            coordinates = box.xyxy[0].tolist()
            detections.append(
                {
                    "class_name": "Weed",
                    "confidence": round(float(box.conf[0]), 4),
                    "box": [round(float(value), 1) for value in coordinates],
                }
            )
        annotated = Image.fromarray(result.plot()[:, :, ::-1])
        return detections, annotated
