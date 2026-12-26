"""Teaches the base model Tento's lessons with a LoRA, on the CPU.

    python train.py BASE_DIR LESSONS.jsonl OUT_DIR [--epochs N] [--batch N]

BASE_DIR holds Qwen/Qwen3-0.6B. Needs torch, transformers and peft. The
adapter is saved after every epoch, so a stopped run keeps its progress.
"""
import argparse
import json
import math
import random
import time

import torch
from peft import LoraConfig, get_peft_model
from transformers import AutoModelForCausalLM, AutoTokenizer


def encode(tokenizer, lesson):
    messages = [{"role": "system", "content": lesson["system"]},
                {"role": "user", "content": lesson["user"]}]
    prompt = tokenizer.apply_chat_template(
        messages, tokenize=False, add_generation_prompt=True, enable_thinking=False)
    before = tokenizer(prompt, add_special_tokens=False).input_ids
    answer = tokenizer(lesson["answer"] + "<|im_end|>", add_special_tokens=False).input_ids
    return before + answer, [-100] * len(before) + answer


def batches(examples, size, r):
    """Lessons of like length together, so little is padding."""
    order = sorted(range(len(examples)), key=lambda i: len(examples[i][0]) + r.random() * 20)
    groups = [order[i:i + size] for i in range(0, len(order), size)]
    r.shuffle(groups)
    return [[examples[i] for i in group] for group in groups]


def collate(group, pad):
    length = max(len(ids) for ids, _ in group)
    ids = torch.tensor([i + [pad] * (length - len(i)) for i, _ in group])
    labels = torch.tensor([t + [-100] * (length - len(t)) for _, t in group])
    mask = torch.tensor([[1] * len(i) + [0] * (length - len(i)) for i, _ in group])
    return {"input_ids": ids, "labels": labels, "attention_mask": mask}


def answer_loss(model, batch):
    """The loss on the answers alone.

    Scoring every position of the prompt against the whole vocabulary would
    need more memory than the machine has.
    """
    base = model.get_base_model()
    hidden = base.model(input_ids=batch["input_ids"], attention_mask=batch["attention_mask"],
                        use_cache=False).last_hidden_state[:, :-1]
    labels = batch["labels"][:, 1:]
    asked = labels != -100
    return torch.nn.functional.cross_entropy(base.lm_head(hidden[asked]), labels[asked])


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("base")
    parser.add_argument("lessons")
    parser.add_argument("out")
    parser.add_argument("--epochs", type=int, default=3)
    parser.add_argument("--batch", type=int, default=8)
    parser.add_argument("--steps", type=int, default=0, help="stop early, to try the pipeline")
    # The lower layers stay as they are: it halves the time and the memory.
    parser.add_argument("--first-layer", type=int, default=14)
    args = parser.parse_args()
    torch.manual_seed(7)
    r = random.Random(7)

    tokenizer = AutoTokenizer.from_pretrained(args.base)
    with open(args.lessons) as lines:
        examples = [encode(tokenizer, json.loads(line)) for line in lines]
    model = AutoModelForCausalLM.from_pretrained(args.base, dtype=torch.float32)
    model.config.use_cache = False
    targets = [name for name, module in model.named_modules()
               if isinstance(module, torch.nn.Linear) and name.startswith("model.layers.")
               and int(name.split(".")[2]) >= args.first_layer]
    model = get_peft_model(model, LoraConfig(r=16, lora_alpha=32, lora_dropout=0.0,
                                             target_modules=targets, task_type="CAUSAL_LM"))
    model.print_trainable_parameters()
    model.train()

    weights = [p for p in model.parameters() if p.requires_grad]
    optimizer = torch.optim.AdamW(weights, lr=3e-4, weight_decay=0.0)
    total = args.epochs * math.ceil(len(examples) / args.batch)
    schedule = torch.optim.lr_scheduler.LambdaLR(
        optimizer, lambda s: min(1.0, (s + 1) / 30) * (0.1 + 0.9 * 0.5 * (1 + math.cos(math.pi * s / total))))
    step, tokens, started, recent = 0, 0, time.time(), []
    for epoch in range(args.epochs):
        for group in batches(examples, args.batch, r):
            batch = collate(group, tokenizer.pad_token_id)
            loss = answer_loss(model, batch)
            loss.backward()
            torch.nn.utils.clip_grad_norm_(weights, 1.0)
            optimizer.step()
            schedule.step()
            optimizer.zero_grad(set_to_none=True)
            step += 1
            tokens += batch["input_ids"].numel()
            recent.append(loss.item())
            if step % 10 == 0 or step == args.steps:
                spent = time.time() - started
                print(f"epoch {epoch + 1} step {step}/{total} loss {sum(recent) / len(recent):.4f} "
                      f"{tokens / spent:.0f} tok/s {spent / 60:.1f} min, "
                      f"about {spent / step * (total - step) / 60:.0f} min left", flush=True)
                recent = []
            if step == args.steps:
                model.save_pretrained(args.out)
                return
        model.save_pretrained(args.out)
        print(f"saved epoch {epoch + 1}", flush=True)


if __name__ == "__main__":
    main()
