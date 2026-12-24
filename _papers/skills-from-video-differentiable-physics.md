---
layout: paper
last_modified_at: "2026-12-24"
share_image: "/images/skills-from-video-share.jpg"
title: "Learning Object Manipulation Skills from Video via Approximate Differentiable Physics"
short: "Manipulation Skills from Video via Differentiable Physics"
description: "Turns one short video of a hand moving an object into a 3D motion that a robot arm can copy. Gravity, contact and grasping in a differentiable simulator settle what the picture leaves open. Try it on your own clip, or use the Python and JavaScript code. IROS 2022."
keywords:
  - "learning from video"
  - "robot learning from human video"
  - "one-shot imitation from video"
  - "video to robot trajectory"
  - "human-to-robot motion retargeting"
  - "imitation from observation"
  - "differentiable physics"
  - "differentiable simulation"
  - "differentiable rendering"
  - "hand-object interaction"
  - "3D reconstruction from a single camera"
  - "real-to-sim"
  - "object manipulation"
  - "Franka Emika Panda"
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
visual: skills
demo_title: "A robot copies what the hand did"
demo_text: "A flat pane shows what the video gives: outlines of the hand, the object and what it ends up next to or on. Sight lines run from the video camera through the outlines to the shapes recovered on a table, and a Franka arm repeats the move. Physics can be switched off to see each frame fitted on its own, where the object floats, sinks or jumps. All 54 benchmark clips of the paper can be watched, and the solver runs live in the browser, also on your own clip (beta). AI agents can use it through window.skillsFromVideo or WebMCP tools; the guide is at https://qureshinomaan.github.io/skills-from-video/llms.txt."
faq:
  - q: "How can a robot learn to move an object from a single video?"
    a: "One way is to recover the motion in 3D and replay it. This method outlines the hand and the object in each frame, searches for a 3D motion that matches the outlines and obeys gravity, contact and grasping, and then has a robot arm follow the path of the hand. The paper shows this on a Franka Emika Panda arm, without reinforcement learning."
  - q: "How do you turn a human video into a robot trajectory?"
    a: "Track the hand and the object, lift them to 3D, and convert the path of the hand into gripper positions with times to close and open. The code on this page does this: it takes a box or an outline of the hand and the object in each frame and returns time, position, orientation and gripper state as JSON or CSV."
  - q: "Why does recovering 3D motion from video need physics?"
    a: "One camera cannot tell a small near object from a large far one, so many 3D motions fit the same picture. Most of them float, sink into the table or jump. Gravity, contact and a grip that moves the object with the hand leave the ones that could really happen. In the paper's benchmark, adding physics raised the number of solved clips from 26 to 49 of 54."
  - q: "Can I try it on my own video?"
    a: "Yes, as a beta on this page. Choose a clip of a few seconds and draw a box around the object. The page follows it, works out the 3D motion and shows a robot arm repeating it. Everything runs in your browser and the video is not uploaded. It works best with a camera that stays still, one hand, and an object that stands out from the table."
  - q: "How is this different from training a robot policy on human videos?"
    a: "A policy learns a general rule from many videos. This method fits one clip at a time by optimisation, needs no robot data, and returns a single explicit path that can be checked before a robot runs it. It does not generalise to new scenes by itself."
  - q: "Can AI agents use it?"
    a: "Yes. An agent with a browser can load clips, run the solver and read the gripper path through window.skillsFromVideo or WebMCP tools, and can pass in its own boxes or a video address. Without a browser, it can run one Python file that needs only NumPy, or one JavaScript file that needs only Node. The guide is at https://qureshinomaan.github.io/skills-from-video/llms.txt."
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
