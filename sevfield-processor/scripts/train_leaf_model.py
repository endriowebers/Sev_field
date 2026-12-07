"""
SevField Processor — Script de Treinamento: Modelo de IA para Segmentação de Folhas
===================================================================================
Treina um modelo YOLOv8-Seg (Ultralytics) de classe única para recortar a lâmina foliar,
removendo marcadores ArUco, dedos do avaliador, prancheta e interferentes de campo.

Uso:
  python train_leaf_model.py --data dataset.yaml --epochs 50 --imgsz 640
"""

import os
import sys
import argparse
from pathlib import Path

def train_leaf_segmentation(data_yaml: str, epochs: int = 50, imgsz: int = 640, base_model: str = "yolov8n-seg.pt"):
    try:
        from ultralytics import YOLO
    except ImportError:
        print("[ERRO] Ultralytics não instalado. Instale com: pip install ultralytics")
        return False

    base_dir = Path(__file__).resolve().parent.parent
    models_dir = base_dir / "models"
    models_dir.mkdir(parents=True, exist_ok=True)

    print("=" * 80)
    print("SEVFIELD — TREINAMENTO DE MODELO DE SEGMENTAÇÃO DE FOLHA (YOLOv8-SEG)")
    print("=" * 80)
    print(f"Dataset Config: {data_yaml}")
    print(f"Épocas: {epochs}")
    print(f"Resolução de Treino: {imgsz} px")
    print(f"Modelo Base: {base_model}")
    print("-" * 80)

    # Inicializa modelo pré-treinado nano de segmentação
    model = YOLO(base_model)

    # Inicia treinamento
    results = model.train(
        data=data_yaml,
        epochs=epochs,
        imgsz=imgsz,
        project=str(models_dir),
        name="train_leaf",
        exist_ok=True,
        save=True,
        plots=True
    )

    best_weights = models_dir / "train_leaf" / "weights" / "best.pt"
    target_weights = models_dir / "leaf_model.pt"

    if best_weights.exists():
        import shutil
        shutil.copy2(best_weights, target_weights)
        print(f"\n[SUCESSO] Modelo treinado gravado em: {target_weights}")
        print("O SevField Processor agora utilizará este modelo automaticamente no Passo 2!")
        return True
    else:
        print("\n[AVISO] Treinamento concluído, verifique os pesos gerados em:", models_dir / "train_leaf")
        return False

if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Treinamento de Segmentação de Folha SevField")
    parser.add_argument("--data", type=str, default="dataset/data.yaml", help="Caminho do arquivo data.yaml do dataset")
    parser.add_argument("--epochs", type=int, default=50, help="Número de épocas de treinamento")
    parser.add_argument("--imgsz", type=int, default=640, help="Tamanho da imagem para treino")
    parser.add_argument("--model", type=str, default="yolov8n-seg.pt", help="Modelo base Ultralytics")
    args = parser.parse_args()

    train_leaf_segmentation(args.data, args.epochs, args.imgsz, args.model)

