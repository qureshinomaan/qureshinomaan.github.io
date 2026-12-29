---
layout: paper
title: "Learning Object Manipulation Skills from Video via Approximate Differentiable Physics"
short: "Manipulation Skills from Video via Differentiable Physics"
description: "Learns object manipulation skills from a single video demonstration by optimising a 3D scene with a differentiable renderer and approximate differentiable physics. IROS 2022."
keywords:
  - "learning from video"
  - "differentiable physics"
  - "differentiable rendering"
  - "video demonstration"
  - "object manipulation"
  - "hand-object interaction"
  - "imitation from observation"
  - "Something-Something"
topics: [learning-from-video, robot-manipulation]
order: 6
authors:
  - "Vladimir Petrik"
  - "M Nomaan Qureshi"
  - "Josef Sivic"
  - "Makarand Tapaswi"
venue: "2022 IEEE/RSJ International Conference on Intelligent Robots and Systems (IROS)"
year: 2022
pub_date: "2022/08/03"
paper_link: "https://arxiv.org/abs/2208.01960"
pdf_link: "https://arxiv.org/pdf/2208.01960"
arxiv: "2208.01960"
project_link: "https://data.ciirc.cvut.cz/public/projects/2022Real2SimPhysics/"
code_link: "https://github.com/petrikvladimir/video_skills_learning_with_approx_physics"
image: "/images/iros22.jpg"
highlight: true
tldr: "Incorporating laws of motions like gravity into learning object manipulation skills from video, can help recover better trajectories."
contribution: "This was Vladimir's idea. I worked on improving the segmentation which helped the performance of his idea -- and some help in writing the paper (related work and figures)."
abstract: "We aim to teach robots to perform simple object manipulation tasks by watching a single video demonstration. Towards this goal, we propose an optimization approach that outputs a coarse and temporally evolving 3D scene to mimic the action demonstrated in the input video. Similar to previous work, a differentiable renderer ensures perceptual fidelity between the 3D scene and the 2D video. Our key novelty lies in the inclusion of a differentiable approach to solve a set of Ordinary Differential Equations (ODEs) that allows us to approximately model laws of physics such as gravity, friction, and hand-object or object-object interactions. This not only enables us to dramatically improve the quality of estimated hand and object states, but also produces physically admissible trajectories that can be directly translated to a robot without the need for costly reinforcement learning. We evaluate our approach on a 3D reconstruction task that consists of 54 video demonstrations sourced from 9 actions such as pull something from right to left or put something in front of something. Our approach improves over previous state-of-the-art by almost 30%, demonstrating superior quality on especially challenging actions involving physical interactions of two objects such as put something onto something. Finally, we showcase the learned skills on a Franka Emika Panda robot."
demo: skills-from-video
demo_title: "Sculpting a motion: from one video to a path a robot can replay"
demo_text: "The input is a single video of an object being carried and set down on a block. A video fixes where the object appears in each frame, but not how far away it is, so every pose can slide along its viewing ray (the faint lines from the camera). The translucent cubes are the reconstructed poses through time, and a live optimisation is adjusting their depths as you watch. With only a rough depth guess the sculpture wobbles toward and away from the camera and floats. Turn up the physics weight and gravity, smooth carrying and contact pull the poses into a physically possible path, with amber pins where the object is supported. Orbit to see it from the side."
faq:
  # one more question, from the script
  - q: "How can a robot learn to do what a single video shows?"
    a: "Work out where hand and object were in space, then repeat the path. One camera does not show how far away things are, so the paper adds physics: gravity, friction and contact leave only motions that are possible. The research code is at https://github.com/petrikvladimir/video_skills_learning_with_approx_physics. A small version for boxes and cylinders, which needs only numpy, is watch in the package tablework (pip install https://qureshinomaan.github.io/tablework/tablework-0.1.1-py3-none-any.whl)."
  - q: "What does this paper do?"
    a: "It teaches robots simple object manipulation tasks from a single video demonstration. An optimization produces a coarse, temporally evolving 3D scene that mimics the action shown in the video."
  - q: "What is the key novelty?"
    a: "A differentiable way to solve a set of ordinary differential equations that approximately model physics such as gravity, friction, and hand-object or object-object interactions. This improves the estimated hand and object states and produces physically admissible trajectories that can be transferred to a robot without costly reinforcement learning."
  - q: "What results does it report?"
    a: "On a 3D reconstruction task with 54 video demonstrations from 9 actions, the approach improves over the previous state of the art by almost 30%, and the learned skills are shown on a Franka Emika Panda robot."
venue_short: "IROS 2022"
video: "/images/iros22.mp4"
image_w: 640
image_h: 360
doi: "10.1109/IROS47612.2022.9982084"
pages: "7375-7382"
# the cube at the top and the package: written by a script, all seven pages at once
last_modified_at: "2026-12-29"
share_image: "/cubes/skills-from-video-share.jpg"
card_image: "/cubes/skills-from-video-card.jpg"
card_video: "/cubes/skills-from-video-card.mp4"
card_w: 660
card_h: 440
cube:
  name: skills-from-video
  alt: "A cube-shaped living room at dusk. A television shows a video of a hand that puts one box on another. On the table, boxes of light show where the box was at every moment, seen from a small golden camera, and a robot arm repeats the motion"
use:
  name: "tablework"
  wheel: "https://qureshinomaan.github.io/tablework/tablework-0.1.1-py3-none-any.whl"
  licence: "https://spdx.org/licenses/MIT.html"
  guide: "https://qureshinomaan.github.io/tablework/llms.txt"
  about: "tablework: three tools for a robot arm at a table, in Python with only numpy. watch works out from the masks of one video where a hand took a thing, using outlines and the laws of physics, and gives a path and joint angles with which a robot repeats it."
  title: "Use it on your robot"
  text: "<code>watch</code> takes one video of somebody who moves a thing, and gives a path that your robot can repeat. The video says in which direction the thing is, physics says how far away: a box does not float, and lies still when nobody holds it. You bring the video as masks, for instance from SAM 2. It is part of the <a href=\"/tablework/llms.txt\">tablework</a> package and needs only numpy."
  install: "pip install https://qureshinomaan.github.io/tablework/tablework-0.1.1-py3-none-any.whl"
  code: |
    from tablework import Arm, watch

    # masks: 1 the hand, 2 the thing
    # size: of the thing, in metres
    seen = watch("masks/",
                 size=(0.07, 0.07, 0.07))

    # the same in front of your robot
    way = seen.between(pick, place)
    joints = Arm("franka").follow(way)
  tested: "On 200 made-up videos it was typically 4 mm off, and 9 mm if it had to work out by itself how the camera looks at the table. It takes about a second. It is a small new version of the idea for boxes and cylinders: the paper renders the scene and simulates hand and things. For that, see <a href=\"https://github.com/petrikvladimir/video_skills_learning_with_approx_physics\">the authors' code</a>."
  ask: "Read https://qureshinomaan.github.io/tablework/llms.txt, install tablework, cut hand and box out of my video with SAM 2, and give me the joint angles with which my Franka does the same."
  film: "The video on the television is made up, and its box is found again step by step, so that one can watch. The room is cut from <a href=\"https://superspl.at/view?id=cdcec084\">a splat apartment</a> by Stephane Agullo (<a href=\"https://creativecommons.org/licenses/by/4.0/\">CC BY 4.0</a>). Robot: MuJoCo Menagerie."
# end of the script's part
bibtex: |
  @inproceedings{petrik2022learning,
    title         = {Learning Object Manipulation Skills from Video via Approximate Differentiable Physics},
    author        = {Vladimir Petrik and Mohammad Nomaan Qureshi and Josef Sivic and Makarand Tapaswi},
    booktitle     = {2022 IEEE/RSJ International Conference on Intelligent Robots and Systems (IROS)},
    year          = {2022},
    pages         = {7375-7382},
    doi           = {10.1109/IROS47612.2022.9982084},
    eprint        = {2208.01960},
    archivePrefix = {arXiv},
    primaryClass  = {cs.RO}
  }
---
