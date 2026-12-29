---
layout: paper
title: "On Time-Indexing as Inductive Bias in Deep RL for Sequential Manipulation Tasks"
short: "Time-Indexing as Inductive Bias"
description: "A policy architecture that executes a different action head for each fixed time window: a simple inductive bias for deep reinforcement learning on sequential manipulation tasks, evaluated on Metaworld."
keywords:
  - "time-indexing"
  - "inductive bias"
  - "deep reinforcement learning"
  - "multi-head policy"
  - "sequential manipulation"
  - "skill learning"
  - "Metaworld"
  - "sample efficiency"
topics: [reinforcement-learning, robot-manipulation]
order: 3
authors:
  - "M Nomaan Qureshi"
  - "Ben Eisner"
  - "David Held"
venue: "Learning Meets Model-based Methods for Manipulation and Grasping Workshop @ IROS"
year: 2023
pub_date: "2024/01/03"
paper_link: "https://arxiv.org/abs/2401.01993"
pdf_link: "https://arxiv.org/pdf/2401.01993"
arxiv: "2401.01993"
image: "/images/multihead.jpg"
highlight: false
tldr: "Manipulation tasks are a sequence of distinct skills like reaching and grasping. A policy that executes a different action head for each fixed time window is a very simple inductive bias, and it outperforms standard single-head policies on Metaworld tasks."
contribution: "I contributed to the idea of using Time-indexing as Inductive Bias in Deep RL for Sequential Manipulation Tasks."
abstract: "While solving complex manipulation tasks, manipulation policies often need to learn a set of diverse skills to accomplish these tasks. The set of skills is often quite multimodal - each one may have a quite distinct distribution of actions and states. Standard deep policy-learning algorithms often model policies as deep neural networks with a single output head (deterministic or stochastic). This structure requires the network to learn to switch between modes internally, which can lead to lower sample efficiency and poor performance. In this paper we explore a simple structure which is conducive to skill learning required for so many of the manipulation tasks. Specifically, we propose a policy architecture that sequentially executes different action heads for fixed durations, enabling the learning of primitive skills such as reaching and grasping. Our empirical evaluation on the Metaworld tasks reveals that this simple structure outperforms standard policy learning methods, highlighting its potential for improved skill acquisition."
demo: time-indexing
demo_title: "One body, many clocks: an action head for each slice of time"
demo_text: "A standard policy has one output head that must represent every skill in a task. The idea here is simpler: give the policy K heads and run head k during the k-th slice of the episode. The ring is the clock, cut into K sectors; as the hand crosses a gap, control passes to the next head and the puck's ribbon changes colour. The manoeuvre passes through the same point twice, and what happens there depends only on which head the clock says is active. Change K, and drag around the ring to scrub time."
faq:
  # one more question, from the script
  - q: "Why does PPO get stuck half-way in a manipulation task with several stages?"
    a: "One network has to do quite different things one after the other, and has to find out by itself when to switch. The paper gives the policy several heads and lets the time decide which one acts. In Python: TimeIndexed in the package stagepolicy, an ordinary PyTorch module that also works with Stable-Baselines3 (pip install https://qureshinomaan.github.io/stagepolicy/stagepolicy-0.1.1-py3-none-any.whl)."
  - q: "What is the idea of time-indexing as an inductive bias?"
    a: "The policy has several action heads and executes them sequentially, each for a fixed duration, instead of using a single output head for the whole task. This lets each head learn one primitive skill such as reaching or grasping."
  - q: "Why not use a single output head?"
    a: "Manipulation tasks need a set of diverse skills whose action and state distributions are quite different. A single-head network has to learn to switch between these modes internally, which can lead to lower sample efficiency and poor performance."
  - q: "How was it evaluated?"
    a: "On Metaworld tasks, where this simple structure outperformed standard policy learning methods."
venue_short: "IROS 2023 Workshop"
image_webp: "/images/multihead.webp"
image_w: 800
image_h: 800
# the cube at the top and the package: written by a script, all seven pages at once
last_modified_at: "2026-12-29"
share_image: "/cubes/time-indexing-share.jpg"
card_image: "/cubes/time-indexing-card.jpg"
card_video: "/cubes/time-indexing-card.mp4"
card_w: 660
card_h: 440
cube:
  name: time-indexing
  alt: "A cube-shaped courtyard at dusk with a robot arm at a round table that is also a clock with three coloured parts. A bright hand shows the time and with it which head of the policy acts: the first fetches a lid, the second puts it on a clay pot, the third brings the arm home"
use:
  name: "stagepolicy"
  wheel: "https://qureshinomaan.github.io/stagepolicy/stagepolicy-0.1.1-py3-none-any.whl"
  licence: "https://spdx.org/licenses/MIT.html"
  guide: "https://qureshinomaan.github.io/stagepolicy/llms.txt"
  about: "stagepolicy: policies for manipulation tasks with stages, as PyTorch modules. TimeIndexed is a policy network with several heads, and the time decides which one acts. With PPO, learning from demonstrations, a Stable-Baselines3 policy and four small practice tasks."
  title: "Use it in your training"
  text: "<code>TimeIndexed</code> is an ordinary PyTorch module with several heads, and the time picks the one that acts. Everything else in your training loop stays as it is. It is part of the <a href=\"/stagepolicy/llms.txt\">stagepolicy</a> package, together with PPO, learning from demonstrations and four small practice tasks."
  install: "pip install https://qureshinomaan.github.io/stagepolicy/stagepolicy-0.1.1-py3-none-any.whl"
  code: |
    from stagepolicy import TimeIndexed

    policy = TimeIndexed(39, 4, heads=3)
    # t: how much of the episode is over
    action = policy(obs, t)[:, 0]

    # or with Stable-Baselines3
    from stagepolicy import sb3
    PPO(sb3.TimeIndexedPolicy, sb3.WithTime(env))
  tested: "Three small practice tasks with stages, three runs each, a million steps of trying: a plain network failed in all nine runs, also when it was told the time. <code>TimeIndexed</code> got there in four, three times out of three with the lid on the pot and once with a ring on a peg. From a hundred good demonstrations, a plain network learned two of the three as well."
  ask: "Read https://qureshinomaan.github.io/stagepolicy/llms.txt, install stagepolicy, and put TimeIndexed into my training script. Keep everything else as it is, and compare the two."
  film: "The policy in the film learned the task by trying, with the package. The faint lines show where the two other heads would go. The room is cut from <a href=\"https://superspl.at/view?id=cdcec084\">a splat apartment</a> by Stephane Agullo (<a href=\"https://creativecommons.org/licenses/by/4.0/\">CC BY 4.0</a>). Robot: MuJoCo Menagerie."
# end of the script's part
bibtex: |
  @misc{qureshi2024timeindexing,
    title         = {On Time-Indexing as Inductive Bias in Deep RL for Sequential Manipulation Tasks},
    author        = {M. Nomaan Qureshi and Ben Eisner and David Held},
    year          = {2024},
    eprint        = {2401.01993},
    archivePrefix = {arXiv},
    primaryClass  = {cs.RO}
  }
---
