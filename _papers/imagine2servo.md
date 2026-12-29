---
layout: paper
title: "Imagine2Servo: Intelligent Visual Servoing with Diffusion-Driven Goal Generation for Robotic Tasks"
short: "Imagine2Servo"
description: "Imagine2Servo lets a robot imagine what it should see next. A fine-tuned image-editing diffusion model turns the current camera view and a text instruction into a sub-goal image, and visual servoing moves the robot until the camera matches it. No goal image is needed in advance. IROS 2024 (Oral)."
keywords:
  - "Imagine2Servo"
  - "visual servoing"
  - "diffusion models"
  - "goal image generation"
  - "sub-goal generation"
  - "visual foresight"
  - "world models for robotics"
  - "generative models for robot control"
  - "InstructPix2Pix"
  - "language-conditioned manipulation"
  - "image editing"
  - "optical flow"
  - "image-based visual servoing"
  - "robot manipulation"
  - "long-range navigation"
topics: [visual-servoing, robot-manipulation, world-models]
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
  # one more question, from the script
  - q: "How do I run Imagine2Servo on my own robot?"
    a: "With Imagine in the Python package rtvs (pip install \"rtvs[all] @ https://qureshinomaan.github.io/rtvs/rtvs-0.1.1-py3-none-any.whl\"). You bring an image editing model, for instance InstructPix2Pix trained on your recordings as in the paper; the package makes the training pairs, checks every drawn picture and moves the robot until its camera sees it. The research code of the paper is at https://github.com/pranjali-pathre/Imagine2Servo."
  - q: "Is Imagine2Servo a world model?"
    a: "Not in the full sense, but it is closely related. Like a world model, it predicts a future observation: a diffusion model takes the current camera image and a text instruction and generates the view the robot should reach next. The paper calls this a visual foresight model. Unlike a world model used for planning, it does not predict the outcome of each possible action. A visual servoing controller works out the motion that makes the camera match the imagined view."
  - q: "How can an image generation or image editing model control a robot?"
    a: "Use it to imagine goals instead of actions. In Imagine2Servo, InstructPix2Pix is fine-tuned on demonstrations so that, given the current camera image and an instruction, it draws the next view on the way to the task. A visual servoing controller, RTVS, then moves the robot until the camera sees that view, and the two steps repeat until the imagined goal stops changing."
  - q: "How is Imagine2Servo different from a vision-language-action (VLA) model?"
    a: "A VLA model maps images and language directly to robot actions. Imagine2Servo maps them to an image of the next sub-goal and leaves the actions to a servoing controller. The sub-goal can be looked at and checked before the robot moves."
  - q: "How is Imagine2Servo related to SuSIE and other sub-goal image methods?"
    a: "SuSIE also uses InstructPix2Pix to propose sub-goal images for manipulation, and pairs it with a learned policy. Imagine2Servo reaches its imagined sub-goals with flow-based visual servoing, so no action policy has to be trained for that step."
  - q: "Can AI agents use Imagine2Servo?"
    a: "Yes. The page has a simulated robot arm that agents can drive through window.imagine2servo or WebMCP tools. An agent can give it a task in words, move the gripper itself, or generate a goal image and have the arm servo to it, which puts the agent in the place of the paper's diffusion model. The guide, with a sketch of the loop for a real robot, is at https://qureshinomaan.github.io/imagine2servo/llms.txt."
  - q: "How well does Imagine2Servo work?"
    a: "In the paper's RLBench reaching tasks, the success rate was 0.65 with a single camera and 0.75 with multiple views, against 0.25 for RTVS servoing without imagined sub-goals. On a real xArm7 it succeeded in 8 of 10 shape-sorting trials and 7 of 10 stacking trials."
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
agents: imagine2servo
code_link: "https://github.com/pranjali-pathre/Imagine2Servo"
project_link: "https://brunda02.github.io/RRC"
arm_title: "Simulator: imagine a goal, servo to it, then run the skill"
arm_text: "Servoing brings the gripper to the right place, and a short fixed motion finishes the job. Here an xArm7, the robot used in the paper's real-world experiments, sorts, stacks, unplugs a charger and opens a drawer that way. Drag the objects while it works and it follows them, type your own task, or raise the goal error to see how far off an imagined goal can be before the skill fails. As above, a renderer plays the role of the diffusion model."
arm_credit: "The controller finds its target by colour, takes depth from the simulator and servos four camera axes. Arm and gripper models: UFACTORY xarm_ros (BSD)."
arm_poster: "/images/imagine2servo-arm.jpg"
venue_short: "IROS 2024"
video: "/images/iros2024.mp4"
image_w: 640
image_h: 480
doi: "10.1109/IROS58592.2024.10802688"
pages: "13466-13472"
# the cube at the top and the package: written by a script, all seven pages at once
last_modified_at: "2026-12-29"
share_image: "/cubes/imagine2servo-share.jpg"
card_image: "/cubes/imagine2servo-card.jpg"
card_video: "/cubes/imagine2servo-card.mp4"
card_w: 660
card_h: 440
cube:
  name: imagine2servo
  alt: "A cube-shaped dining room at dusk with a robot arm. A golden frame shows the view that the camera should reach next, coloured light shows which way things still have to go, and the picture of that view hangs on the wall. On the base stands: go to the cactus"
use:
  name: "rtvs"
  wheel: "https://qureshinomaan.github.io/rtvs/rtvs-0.1.1-py3-none-any.whl"
  licence: "https://spdx.org/licenses/MIT.html"
  guide: "https://qureshinomaan.github.io/rtvs/agents.txt"
  about: "Imagine, part of the rtvs Python package: the Imagine2Servo loop around any image model. The model draws what the camera should see next, the package checks whether a camera could see that from near here, and visual servoing moves the robot until it does."
  title: "Use it on your robot"
  text: "<code>Imagine</code> is the loop of the paper around an image model of your choice. The model draws what the camera should see next. The package checks that a camera could see this from near here, and moves the robot until it does. Then the model draws again. It is part of the <a href=\"/rtvs/agents.txt\">rtvs</a> package."
  install: "pip install \"rtvs[all] @ https://qureshinomaan.github.io/rtvs/rtvs-0.1.1-py3-none-any.whl\""
  code: |
    from rtvs import Imagine, Setup

    def draw(picture, words):
        ...    # any image editing model

    setup = Setup.load("robot.json")
    robot = Imagine(draw, setup)
    while not robot.done:
        v = robot(look(), "go to the red mug")
        send_speeds(v)
  tested: "In a practice room that draws the pictures itself and spoils them a little, it arrived in 8 of 8 runs, typically 2 cm off. The package brings no image model. <code>rtvs pairs</code> turns your recordings into training pictures for InstructPix2Pix, the model of the paper, and <code>from_diffusers</code> plugs the trained model in. It has been tested in simulation, not on a real robot yet."
  ask: "Read https://qureshinomaan.github.io/rtvs/agents.txt, section 5. You are the image model: take the picture now.png, draw the view from 20 cm closer to the red mug, check it with \"rtvs possible\", and tell me what to send to the robot with \"rtvs step\"."
  film: "In the film, the pictures of the next view come from the room itself, spoiled a little. They stand in for the image model. The room is cut from <a href=\"https://superspl.at/view?id=cdcec084\">a splat apartment</a> by Stephane Agullo (<a href=\"https://creativecommons.org/licenses/by/4.0/\">CC BY 4.0</a>). Robot: MuJoCo Menagerie."
# end of the script's part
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
