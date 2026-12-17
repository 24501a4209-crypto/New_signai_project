import torch
import torch.nn as nn

# Exact 24-class vocabulary from INCLUDE-24 Medical Modified & Pytorch_Training_Code.ipynb
DEFAULT_CLASSES = [
    "Baby",
    "Bill",
    "Boy",
    "Brother",
    "cold",
    "Daughter",
    "Deaf",
    "Doctor",
    "dry",
    "Family",
    "Father",
    "Girl",
    "healthy",
    "Heavy",
    "High",
    "Hospital",
    "Medicine",
    "Money",
    "Mother",
    "Patient",
    "sick",
    "Sister",
    "Son",
    "Weak",
]

FEATURE_DIM = 1662  # Pose (33*4) + Face (468*3) + Left Hand (21*3) + Right Hand (21*3)
TARGET_FRAMES = 60


class SignRecognizer(nn.Module):
    """
    Exact Bi-LSTM + Soft-Attention architecture from app.py and Pytorch_Training_Code.ipynb.
    Input:  (B, 60, 1662) float32 tensor of raw MediaPipe Holistic landmarks
    Output: (B, n_cls) logits
    """

    def __init__(self, in_dim: int = FEATURE_DIM, n_cls: int = 24, hidden: int = 128, drop: float = 0.4):
        super().__init__()
        self.lstm = nn.LSTM(in_dim, hidden, 1, batch_first=True, bidirectional=True)
        self.attn = nn.Linear(hidden * 2, 1)
        self.norm = nn.LayerNorm(hidden * 2)
        self.head = nn.Sequential(
            nn.Linear(hidden * 2, hidden),
            nn.ReLU(),
            nn.Dropout(drop),
            nn.Linear(hidden, n_cls),
        )

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        h, _ = self.lstm(x)
        alpha = torch.softmax(self.attn(h).squeeze(-1), dim=1)
        ctx = (h * alpha.unsqueeze(-1)).sum(dim=1)
        return self.head(self.norm(ctx))
