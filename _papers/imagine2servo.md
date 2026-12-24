---
layout: paper
title: "Imagine2Servo: Intelligent Visual Servoing with Diffusion-Driven Goal Generation for Robotic Tasks"
short: "Imagine2Servo"
description: "Imagine2Servo uses diffusion-based image editing to generate intermediate goal images for visual servoing, enabling long-range navigation and manipulation without a predefined goal image. IROS 2024 (Oral)."
keywords:
  - "Imagine2Servo"
  - "visual servoing"
  - "diffusion models"
  - "goal image generation"
  - "sub-goal generation"
  - "image editing"
  - "optical flow"
  - "image-based visual servoing"
  - "robot manipulation"
  - "long-range navigation"
topics: [visual-servoing, robot-manipulation]
order: 2
authors:
  - "Pranjali Pathre"
  - "Gunjan Gupta"
  - "M Nomaan Qureshi"
  - "Mandyam Brunda"
  - "Samarth Brahmbhatt"
  - "K Madhava Krishna"
venue: "2024 IEEE/RSJ International Conference on Intelligent Robots and Systems (IROS)"
year: 2024
note: "Oral"
pub_date: "2024/10/16"
paper_link: "https://arxiv.org/abs/2410.12432"
pdf_link: "https://arxiv.org/pdf/2410.12432"
arxiv: "2410.12432"
image: "/images/iros2024.jpg"
highlight: true
tldr: "How do we use foundational vision models for robot tasks? Diffusion models are very good at generating image goals, servoing is very good at reaching them. Combining the two is a natural fit."
contribution: "I came up with the formulation for this paper. Pranjali did most of the work and Gunjan did the real world robot experiments. "
abstract: "Visual servoing, the method of controlling robot motion through feedback from visual sensors, has seen significant advancements with the integration of optical flow-based methods. However, its application remains limited by inherent challenges, such as the necessity for a target image at test time, the requirement of substantial overlap between initial and target images, and the reliance on feedback from a single camera. This paper introduces Imagine2Servo, an innovative approach leveraging diffusion-based image editing techniques to enhance visual servoing algorithms by generating intermediate goal images. This methodology allows for the extension of visual servoing applications beyond traditional constraints, enabling tasks like long-range navigation and manipulation without predefined goal images. We propose a pipeline that synthesizes subgoal images grounded in the task at hand, facilitating servoing in scenarios with minimal initial and target image overlap and integrating multi-camera feedback for comprehensive task execution. Our contributions demonstrate a novel application of image generation to robotic control, significantly broadening the capabilities of visual servoing systems. Real-world experiments validate the effectiveness and versatility of the Imagine2Servo framework in accomplishing a variety of tasks, marking a notable advancement in the field of visual servoing."
demo: imagine2servo
demo_title: "Simulator: imagine a sub-goal, servo to it, repeat, in a real scene"
demo_text: "Servoing only works when the goal image overlaps what the camera currently sees. Here the camera starts on a poster on the wall of a real, captured robot workspace, and the task goal is a mark on the table, so the two images share nothing and servoing straight to the goal has no flow to follow. Imagine2Servo instead generates a nearby sub-goal image, servos to it, and repeats until the task is done. In this toy version a renderer of the captured scene plays the role of the diffusion model that imagines the sub-goal images."
faq:
  - q: "What is Imagine2Servo?"
    a: "Imagine2Servo is an approach that uses diffusion-based image editing to generate intermediate goal images for visual servoing, so that a robot can servo toward sub-goal images grounded in the task instead of needing a predefined goal image."
  - q: "What limitations of visual servoing does it address?"
    a: "Classical and flow-based visual servoing needs a target image at test time, needs substantial overlap between the initial and target images, and relies on feedback from a single camera. Imagine2Servo generates sub-goal images to remove the first two constraints and integrates multi-camera feedback."
  - q: "What does Imagine2Servo enable?"
    a: "Tasks such as long-range navigation and manipulation without predefined goal images, including scenarios with minimal overlap between the initial and target views. The paper validates the framework with real-world experiments."
agent_note_title: "Why optical flow is useful for robot agents"
agent_note: "Optical flow between the current camera image and a goal image tells a robot, for every tracked point, which way and how far the image still has to move. A visual-servoing controller turns that flow directly into a velocity command and stops when the flow vanishes. So an agent that can produce, retrieve or imagine a goal image can hand the low-level motion to visual servoing, without a 3D model of the scene or a hand-written motion plan, and it can read the remaining flow as a dense, interpretable measure of how far it is from done."
demo_credit: "Scene: the UR5 workspace capture released with SplatSim, used here only as an environment; it is not from the Imagine2Servo paper."
arm_demo: imagine2servo-arm
arm_title: "Simulator: imagine a goal, servo to it, then run the skill"
arm_text: "Servoing brings the gripper to the right place, and a short fixed motion finishes the job. Here an xArm7, the robot used in the paper's real-world experiments, sorts, stacks, unplugs a charger and opens a drawer that way. Drag the objects while it works and it follows them, type your own task, or raise the goal error to see how far off an imagined goal can be before the skill fails. As above, a renderer plays the role of the diffusion model."
arm_credit: "The controller finds its target by colour, takes depth from the simulator and servoes four camera axes. Arm and gripper models: UFACTORY xarm_ros (BSD)."
arm_poster: "/images/imagine2servo-arm.jpg"
venue_short: "IROS 2024"
video: "/images/iros2024.mp4"
image_w: 640
image_h: 480
doi: "10.1109/IROS58592.2024.10802688"
pages: "13466-13472"
bibtex: |
  @inproceedings{pathre2024imagine2servo,
    title         = {Imagine2Servo: Intelligent Visual Servoing with Diffusion-Driven Goal Generation for Robotic Tasks},
    author        = {Pranjali Pathre and Gunjan Gupta and M. Nomaan Qureshi and Mandyam Brunda and Samarth Brahmbhatt and K. Madhava Krishna},
    booktitle     = {2024 IEEE/RSJ International Conference on Intelligent Robots and Systems (IROS)},
    year          = {2024},
    pages         = {13466-13472},
    doi           = {10.1109/IROS58592.2024.10802688},
    eprint        = {2410.12432},
    archivePrefix = {arXiv},
    primaryClass  = {cs.RO},
    url           = {https://arxiv.org/abs/2410.12432}
  }
---
