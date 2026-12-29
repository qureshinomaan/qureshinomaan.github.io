---
layout: paper
title: "Deep Sequenced Linear Dynamical Systems for Manipulation Policy Learning"
short: "Deep Sequenced Linear Dynamical Systems"
description: "Differentiable, sequenced linear dynamical systems used as an inductive bias for learning robot manipulation policies. ICLR 2022 Workshop on Generalizable Policy Learning in the Physical World."
keywords:
  - "linear dynamical systems"
  - "sequenced LDS"
  - "differentiable dynamical systems"
  - "inductive bias"
  - "manipulation policy learning"
  - "reinforcement learning"
  - "policy structure"
topics: [reinforcement-learning, robot-manipulation]
order: 8
authors:
  - "M Nomaan Qureshi"
  - "Ben Eisner"
  - "David Held"
venue: "ICLR 2022 Workshop on Generalizable Policy Learning in Physical World"
year: 2022
pub_date: "2022"
paper_link: "https://openreview.net/forum?id=rF-fT4pN1Wc"
pdf_link: "https://openreview.net/pdf?id=rF-fT4pN1Wc"
image: "/images/dlds.jpg"
highlight: true
tldr: "What inductive bias to use for policy learning in manipulation tasks? We found out that simple linear dynamical systems work surprisingly well when you make them differentiable.  "
contribution: "I came up with the idea of differentiable linear dynamical systems and how they can be integrated into policy learning. I did most for this paper. Ben introduced me to dynamical systems and manipulation policy learning and was a wonderful mentor. Prof. David was the main advisor and provided invaluable feedback."
demo: deep-sequenced-lds
demo_title: "A form taking shape: a policy made of linear dynamical systems"
demo_text: "Each of the eight thousand particles follows the same simple rule, a linear dynamical system that pulls it toward its own attractor point: x′ = A(g − x). The policy is a short sequence of such systems. When one has brought everything to its attractors, the next takes over and a new form assembles, with an amber wave marking the handoff. Because every system is stable, a shove is simply absorbed. Change the stiffness and the swirl of A, shove the cloud, or step through the sequence yourself."
venue_short: "ICLR 2022 Workshop"
image_webp: "/images/dlds.webp"
image_w: 1100
image_h: 603
faq:
  # one more question, from the script
  - q: "What is a policy made of sequenced linear dynamical systems?"
    a: "The network does not output actions. It outputs goals, and a few learned linear systems y' = R (y - goal) + push take turns to pull the robot towards them. R is built so that it is always stable, so the motion is smooth and ends at the goal. In Python: SequencedLDS in the package stagepolicy (pip install \"stagepolicy @ git+https://github.com/qureshinomaan/stagepolicy\")."
# the cube at the top and the package: written by a script, all seven pages at once
last_modified_at: "2026-12-29"
share_image: "/cubes/sequenced-lds-share.jpg"
card_image: "/cubes/sequenced-lds-card.jpg"
card_video: "/cubes/sequenced-lds-card.mp4"
card_w: 660
card_h: 440
cube:
  name: sequenced-lds
  alt: "A cube-shaped courtyard at dusk with a robot arm that puts a ring on a peg. Hundreds of small lights and the light on the table show how a linear system pulls everything towards a golden goal, and the hand follows the same rule"
use:
  name: "stagepolicy"
  repo: "https://github.com/qureshinomaan/stagepolicy"
  licence: "https://spdx.org/licenses/MIT.html"
  guide: "https://qureshinomaan.github.io/stagepolicy/llms.txt"
  about: "stagepolicy: policies for manipulation tasks with stages, as PyTorch modules. SequencedThree small practice tasks with stages, three runs each, a million steps of trying: a plain network failed in all nine runs, <code>SequencedLDS</code> got there in five, twice with a lid on a pot, twice with a box over a wall and once with a ring on a peg. From a hundred demonstrations it was by far the best at the ring, with 70 % against 12 % for a plain network, and behind at pushing, with 73 % against 100 %. lets a network set goals for a few learned linear dynamical systems, which take turns and pull the robot there. They are stable no matter what is learned."
  title: "Use it in your training"
  text: "With <code>SequencedThree small practice tasks with stages, three runs each, a million steps of trying: a plain network failed in all nine runs, <code>SequencedLDS</code> got there in five, twice with a lid on a pot, twice with a box over a wall and once with a ring on a peg. From a hundred demonstrations it was by far the best at the ring, with 70 % against 12 % for a plain network, and behind at pushing, with 73 % against 100 %.</code>, the network does not act itself. It sets goals, and a few learned linear systems take turns to pull the robot there. They only ever pull inwards, no matter what is learned. It is an ordinary PyTorch module, part of the <a href=\"https://github.com/qureshinomaan/stagepolicy\">stagepolicy</a> package."
  install: "pip install \"stagepolicy @ git+https://github.com/qureshinomaan/stagepolicy\""
  code: |
    from stagepolicy import SequencedThree small practice tasks with stages, three runs each, a million steps of trying: a plain network failed in all nine runs, <code>SequencedLDS</code> got there in five, twice with a lid on a pot, twice with a box over a wall and once with a ring on a peg. From a hundred demonstrations it was by far the best at the ring, with 70 % against 12 % for a plain network, and behind at pushing, with 73 % against 100 %.

    policy = SequencedThree small practice tasks with stages, three runs each, a million steps of trying: a plain network failed in all nine runs, <code>SequencedLDS</code> got there in five, twice with a lid on a pot, twice with a box over a wall and once with a ring on a peg. From a hundred demonstrations it was by far the best at the ring, with 70 % against 12 % for a plain network, and behind at pushing, with 73 % against 100 %.(
        obs=39, act=4, horizon=500,
        # what the actions change:
        # hand x, y, z and gripper
        state=[0, 1, 2, 3],
        # by how much, in one step
        scale=[0.01, 0.01, 0.01, -0.1])

    # five actions, one after the other
    actions = policy(obs, t)
  tested: "Three small practice tasks with stages, three runs each, a million steps of trying: a plain network failed in all nine runs, <code>SequencedLDS</code> got there in five, twice with a lid on a pot, twice with a box over a wall and once with a ring on a peg. From a hundred demonstrations it was by far the best at the ring, with 70 % against 12 % for a plain network, and behind at pushing, with 73 % against 100 %."
  ask: "Read https://qureshinomaan.github.io/stagepolicy/llms.txt, install stagepolicy, and try SequencedThree small practice tasks with stages, three runs each, a million steps of trying: a plain network failed in all nine runs, <code>SequencedLDS</code> got there in five, twice with a lid on a pot, twice with a box over a wall and once with a ring on a peg. From a hundred demonstrations it was by far the best at the ring, with 70 % against 12 % for a plain network, and behind at pushing, with 73 % against 100 %. in my training script. Find out state and scale by sending one action at a time."
  film: "The policy in the film learned the task by trying, with the package, and solves 93 % of new starts. The small lights follow the same rule as the hand, only slower. The room is cut from <a href=\"https://superspl.at/view?id=cdcec084\">a splat apartment</a> by Stephane Agullo (<a href=\"https://creativecommons.org/licenses/by/4.0/\">CC BY 4.0</a>). Robot: MuJoCo Menagerie."
# end of the script's part
bibtex: |
  @inproceedings{qureshi2022deep,
    title     = {Deep Sequenced Linear Dynamical Systems for Manipulation Policy Learning},
    author    = {Mohammad Nomaan Qureshi and Ben Eisner and David Held},
    booktitle = {ICLR 2022 Workshop on Generalizable Policy Learning in Physical World},
    year      = {2022},
    url       = {https://openreview.net/forum?id=rF-fT4pN1Wc}
  }
---
