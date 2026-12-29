---
layout: paper
last_modified_at: "2026-12-25"
package_at: "#use"
share_image: "/images/splatsim-share.jpg"
title: "SplatSim: Zero-Shot Sim2Real Transfer of RGB Manipulation Policies Using Gaussian Splatting"
short: "SplatSim"
description: "SplatSim renders robot simulators with 3D Gaussian Splatting, so that manipulation policies trained on simulated RGB images transfer zero-shot to real robots (ICRA 2025). Try UR5, Franka, bimanual YAM, ALOHA 2 and SO-101 in the browser, or turn a splat scan into LeRobot training data."
keywords:
  - "SplatSim"
  - "Gaussian Splatting"
  - "3D Gaussian Splatting for robotics"
  - "3DGS robot simulation"
  - "Real2Sim"
  - "Real2Sim2Real"
  - "Sim2Real"
  - "sim-to-real transfer"
  - "zero-shot transfer"
  - "digital twin"
  - "synthetic data for robot learning"
  - "photorealistic robot simulator"
  - "RGB manipulation policies"
  - "imitation learning"
  - "LeRobot dataset"
  - "bimanual YAM"
  - "Franka Panda"
  - "UR5"
  - "ALOHA 2"
  - "SO-101"
  - "MuJoCo"
topics: [sim-to-real, gaussian-splatting, robot-manipulation]
order: 1
authors:
  - "M Nomaan Qureshi"
  - "Sparsh Garg"
  - "Francisco Yandun"
  - "David Held"
  - "George Kantor"
  - "Abhisesh Silwal"
venue: "2025 IEEE International Conference on Robotics and Automation (ICRA)"
year: 2025
pub_date: "2024/09/16"
paper_link: "https://arxiv.org/abs/2409.10161"
pdf_link: "https://arxiv.org/pdf/2409.10161"
arxiv: "2409.10161"
project_link: "https://splatsim.github.io/videos.html"
project_label: "Videos"
code_link: "https://github.com/qureshinomaan/SplatSim"
image: "/images/icra2024.jpg"
card_image: "/splatsim/media/cubes-card.jpg"
card_video: "/splatsim/media/cubes-card.mp4"
card_w: 660
card_h: 440
share_video: "/splatsim/media/cubes.mp4"
highlight: true
tldr: "How do we scale up robot learning? Data is the magic which makes deep learning work, but for robots it is very expensive to collect data in the real world. We combine Gaussian Splatting with simulators to create a pipeline which can generate very realistic looking data for robots."
contribution: "I came up with the idea of using Gaussian Splatting as a renderer over Simulators and wrote most of the code. Sparsh's contribution was crucial in the early implementations of SplatSim, especially helping in coding the initial scripts for forward kinematics. However, he was away due to an internship for rest of the project. I wrote most of the paper while Sparsh made all the amazing figures for the paper. Francisco was very helpful in day to day discussions and solving system issues. Prof. David provided some very good advice on deploying policies in the real world.  Prof. George and Prof. Abhi provided invaluable insights on making the SplatSim framework practical and applicable to real world robots. Their focus, especially on the practicality of solution which can be deployed to real world fields was crucial."
abstract: "Sim2Real transfer, particularly for manipulation policies relying on RGB images, remains a critical challenge in robotics due to the significant domain shift between synthetic and real-world visual data. In this paper, we propose SplatSim, a novel framework that leverages Gaussian Splatting as the primary rendering primitive to reduce the Sim2Real gap for RGB-based manipulation policies. By replacing traditional mesh representations with Gaussian Splats in simulators, SplatSim produces highly photorealistic synthetic data while maintaining the scalability and cost-efficiency of simulation. We demonstrate the effectiveness of our framework by training manipulation policies within SplatSim and deploying them in the real world in a zero-shot manner, achieving an average success rate of 86.25%, compared to 97.5% for policies trained on real-world data."
demo: splatsim
visual: splatsim
demo_title: "Five robots, made of splats"
demo_text: "ALOHA 2, a Franka Panda, two YAM arms, a UR5 and an SO-101 as 3D Gaussian splats in the browser, each at work in its own photoreal room. A physics simulator moves the robots and every splat rides on one link, so the picture looks like a photo while the motion comes from simulation. Pose the robots, play recorded pick-and-place tasks and look through their cameras. AI agents can drive it through window.splatsim or WebMCP tools. The same robots come as a small Python package that needs no GPU, poses robots, makes LeRobot datasets and turns a Gaussian splat scan of a real robot into a movable one; the guide is at https://qureshinomaan.github.io/splatsim/llms.txt."
faq:
  - q: "What is SplatSim?"
    a: "SplatSim is a framework that uses Gaussian Splatting as the primary rendering primitive inside a robot simulator, replacing traditional mesh representations, to reduce the Sim2Real gap for manipulation policies that take RGB images as input."
  - q: "What result does SplatSim report?"
    a: "Manipulation policies trained in SplatSim and deployed on the real robot zero-shot achieved an average success rate of 86.25%, compared to 97.5% for policies trained on real-world data."
  - q: "How do I turn a Gaussian splat scan of my robot into a simulation?"
    a: "Train 3D Gaussian Splatting on a video of the robot, then run one command from the splatsim_easy package: splatsim scan --splat point_cloud.ply --robot ur5 --deg with the joint angles from the scan. It finds the table and the robot at any scale and orientation, labels every Gaussian with the robot link it belongs to, and saves a robot you can move. It was tested on the paper's real UR5 scan and on simulated scans of Franka, YAM, ALOHA 2 and SO-101. The guide is at https://qureshinomaan.github.io/splatsim/llms.txt."
  - q: "Is SplatSim a real2sim2real method?"
    a: "It fits the description. The robot and its scene are scanned as Gaussian splats (real2sim), policies are trained on images rendered in the simulator, and the policies run on the real robot without fine-tuning (sim2real). The paper itself calls the whole thing zero-shot Sim2Real transfer."
  - q: "How does SplatSim render a moving robot from a static capture?"
    a: "The scene is captured once as Gaussian splats. Each splat is assigned to the simulator body it belongs to, such as a robot link or an object, and is moved rigidly with that body as the physics simulator updates its pose. On this page you can colour the splats by link and drag the grippers to see it."
  - q: "Which robots can I use, and does it support bimanual setups?"
    a: "The splatsim_easy package comes with a UR5 with a Robotiq gripper, a Franka Panda, I2RT's bimanual YAM station, ALOHA 2 and SO-101. The YAM station has one overhead and two wrist cameras at the positions I2RT publishes. Other arms can be loaded from a URDF or MuJoCo file and posed and photographed."
  - q: "Can I make robot training data with Gaussian splatting and without a real robot?"
    a: "Yes. The command splatsim data --robot yam --task \"put the apple on the plate\" --episodes 10 simulates the grasps in MuJoCo, keeps the successful ones, renders every camera with Gaussian splats and saves a LeRobot v3.0 dataset. It needs no GPU: an episode with three cameras took about half a minute on two CPU cores. No policy has been trained on this toolkit's data and tested on a real robot yet; the paper did that with its own pipeline."
  - q: "Can AI agents use SplatSim?"
    a: "Yes. The guide at https://qureshinomaan.github.io/splatsim/llms.txt is written for them, and every command ends with one line of JSON that says what was made or what to change. Agents with a browser can drive the robots on this page through window.splatsim or WebMCP tools."
  - q: "Where can I find the SplatSim code and project page?"
    a: "Research code: https://github.com/qureshinomaan/SplatSim. Easy toolkit and guide: https://qureshinomaan.github.io/splatsim/llms.txt. Project page: https://qureshinomaan.github.io/papers/splatsim/ (https://splatsim.github.io leads here too). Videos from the paper: https://splatsim.github.io/videos.html. Paper: https://arxiv.org/abs/2409.10161."
demo_credit: "The UR5, its lab, the apple and the banana are real scans released with SplatSim. The other robots are splats sampled from their public simulator models. The other four rooms are cut from a splat apartment by Stephane Agullo (https://sa3d.fr, CC BY 4.0)."
venue_short: "ICRA 2025"
video: "/images/icra2024.mp4"
image_w: 600
image_h: 336
doi: "10.1109/ICRA55743.2025.11128339"
pages: "6502-6509"
bibtex: |
  @inproceedings{qureshi2025splatsim,
    title         = {SplatSim: Zero-Shot Sim2Real Transfer of RGB Manipulation Policies Using Gaussian Splatting},
    author        = {Mohammad Nomaan Qureshi and Sparsh Garg and Francisco Yandun and David Held and George Kantor and Abhisesh Silwal},
    booktitle     = {2025 IEEE International Conference on Robotics and Automation (ICRA)},
    year          = {2025},
    pages         = {6502-6509},
    doi           = {10.1109/ICRA55743.2025.11128339},
    eprint        = {2409.10161},
    archivePrefix = {arXiv},
    primaryClass  = {cs.RO},
    url           = {https://arxiv.org/abs/2409.10161}
  }
---
