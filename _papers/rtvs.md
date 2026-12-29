---
layout: paper
last_modified_at: "2026-12-29"
package_at: "#package"
share_image: "/images/rtvs-share.jpg"
title: "RTVS: A Lightweight Differentiable MPC Framework for Real-Time Visual Servoing"
short: "RTVS"
description: "RTVS is a real-time visual servoing controller: it predicts the optical flow that each camera motion would cause and picks the motion that leads to the goal image. A lightweight, differentiable model predictive control (MPC) method with one-file Python and JavaScript versions. IROS 2021."
keywords:
  - "RTVS"
  - "real-time visual servoing"
  - "visual servoing"
  - "differentiable MPC"
  - "model predictive control"
  - "cross-entropy method"
  - "optical flow"
  - "interaction matrix"
  - "image Jacobian"
  - "visual model predictive control"
  - "goal-image control"
  - "world models for robotics"
  - "6-DoF"
  - "Habitat simulator"
  - "DeepMPCVS"
topics: [visual-servoing, world-models]
order: 9
authors:
  - "M Nomaan Qureshi*"
  - "Pushkal Katara*"
  - "Abhinav Gupta*"
  - "Harit Pandya"
  - "YVS Harish"
  - "AadilMehdi Sanchawala"
  - "Gourav Kumar"
  - "Brojeshwar Bhowmick"
  - "K Madhava Krishna"
venue: "2021 IEEE/RSJ International Conference on Intelligent Robots and Systems (IROS)"
year: 2021
pub_date: "2021"
paper_link: "https://ieeexplore.ieee.org/abstract/document/9636290"
doi: "10.1109/IROS51168.2021.9636290"
video_link: "https://www.youtube.com/watch?v=iQidWKBwkDw"
image: "/images/rtvs.jpg"
card_image: "/rtvs/media/cubes-card.jpg"
card_video: "/rtvs/media/cubes-card.mp4"
card_w: 660
card_h: 440
share_video: "/rtvs/media/cubes-row.mp4"
highlight: false
tldr: "Simple extension of DeepMPCVS for real-time visual servoing. Although simple, we later built upon this to several cool works. In general, got me interested in visual servoing."
contribution: "First paper! I came up with the core idea of using a lightweight neural network, instead of heavy lstm pipeline. Pushkal and Abhinav helped me refine the idea and wrote the paper. Harit and Gaurav helped with the paper writing and initial problem formulation. Prof. Madhava was the main advisor."
demo: rtvs
visual: garden
code_link: "https://github.com/VedanshM/RTVS"
pdf_link: "https://bonjovi1.github.io/assets/pdf/RTVS.pdf"
project_link: "https://bonjovi1.github.io/RTVS/"
demo_title: "See the flow, and the matrix that moves it"
demo_text: "A camera servos to a goal view inside a real garden captured as Gaussian splats. The view is tinted by the optical flow still left to the goal, with particles streaming along it, and the real colours return on arrival. The interaction matrix is drawn as six flow fields, one per camera axis, computed from the scene's depth. A compact browser version of the RTVS controller drives the camera. AI agents can drive it too, through window.rtvs or WebMCP tools; the guide is at https://qureshinomaan.github.io/rtvs/llms.txt."
agent_note_title: "Why optical flow is useful for robot agents"
agent_note: "Optical flow between the current camera image and a goal image tells a robot, for every tracked point, which way and how far the image still has to move. A visual-servoing controller turns that flow directly into a velocity command and stops when the flow vanishes. So an agent that can produce, retrieve or imagine a goal image can hand the low-level motion to visual servoing, without a 3D model of the scene or a hand-written motion plan, and it can read the remaining flow as a dense, interpretable measure of how far it is from done."
demo_credit: "Scene: the garden from the Mip-NeRF 360 dataset (Barron et al., CVPR 2022), reduced for the web. It is not from the RTVS paper."
venue_short: "IROS 2021"
video: "/images/rtvs.mp4"
image_w: 600
image_h: 338
pages: "3798-3805"
abstract: "Recent data-driven approaches to visual servoing have shown improved performances over classical methods due to precise feature matching and depth estimation. Some recent servoing approaches use a model predictive control (MPC) framework which generalise well to novel environments and are capable of incorporating dynamic constraints, but are computationally intractable in real-time, making it difficult to deploy in real-world scenarios. On the contrary, single-step methods optimise greedily and achieve high servoing rates, but lack the benefits of the MPC multi-step ahead formulation. In this paper, we make the best of both worlds and propose a lightweight visual servoing MPC framework which generates optimal control near real-time at a frequency of 10.52 Hz. This work utilises the differential cross-entropy sampling method for quick and effective control generation along with a lightweight neural network, significantly improving the servoing frequency. We also propose a flow depth normalisation layer which ameliorates the issue of inferior predictions of two view depth from the flow network. We conduct extensive experimentation on the Habitat simulator and show a notable decrease in servoing time in comparison with other approaches that optimise over a time horizon. We achieve the right balance between time and performance for visual servoing in six degrees of freedom (6DoF), while retaining the advantageous MPC formulation."
faq:
  - q: "How does RTVS relate to world models?"
    a: "They share one idea: predict what the robot will see after an action, then choose the action with the best prediction. A learned world model gets that prediction from data. RTVS gets it from geometry: the interaction matrix predicts the optical flow a camera velocity will cause, and the controller picks the velocity whose predicted flow best matches the flow to the goal image. The paper itself describes this as model predictive control, not as a world model."
  - q: "What is the interaction matrix in visual servoing?"
    a: "The interaction matrix, also called the image Jacobian, says how each image point moves when the camera moves. For a point at (x, y) with depth Z it has two rows and six columns, one column per camera axis. The three translation columns are divided by depth, so near points move more; the three rotation columns do not depend on depth. The page draws each column as a flow field over a real scene."
  - q: "How can I control a robot camera from optical flow and a goal image?"
    a: "Compute optical flow from the current image to the goal image, get a depth estimate, and pass both to a visual servoing controller, which returns a 6-DoF camera velocity. Apply it, look again and repeat until the flow is gone. The rtvs package does all of this, and first finds out how the camera sits on the robot; its guide is at https://qureshinomaan.github.io/rtvs/agents.txt. A one-file Python version of the controller that needs only NumPy is at https://qureshinomaan.github.io/rtvs/rtvs.py, and a JavaScript version is at https://qureshinomaan.github.io/rtvs/rtvs.js."
  - q: "Can AI agents use RTVS?"
    a: "Yes. The page exposes a live servoing scene on window.rtvs and as WebMCP tools: an agent can read the flow error and camera pose, send velocities, or let the controller finish. The same controller can be downloaded as a single Python or JavaScript file. The guide for agents is at https://qureshinomaan.github.io/rtvs/llms.txt."
  - q: "How fast and accurate is RTVS in the paper?"
    a: "In the Habitat simulator on eight indoor scenes, RTVS ran at 10.52 Hz with optical flow included. Average total servoing time was 166 seconds against 655 seconds for DeepMPCVS, with a final error of 0.02 m and 0.59 degrees."
  - q: "Which way does my robot's camera move? Do I need hand-eye calibration for visual servoing?"
    a: "You need to know how the camera sits on the robot, but you do not need a printed board for it. The calibrate function of the rtvs package makes six small moves, one per axis, measures the optical flow each one causes, and works out the camera's angle and place on the hand, its focal length, mirrored pictures and swapped or reversed axes. On 60 simulated robots the angle was typically 0.25 degrees off. For the camera's place to a millimetre, use a printed board; the package has the tools for that too."
  - q: "What is RTVS?"
    a: "RTVS is a lightweight model predictive control (MPC) framework for visual servoing. It generates control near real time, at a frequency of 10.52 Hz, while keeping the multi-step-ahead MPC formulation."
  - q: "How does RTVS reach near real-time rates?"
    a: "It uses the differential cross-entropy sampling method for quick and effective control generation, together with a lightweight neural network, which significantly improves the servoing frequency. Earlier MPC-based servoing approaches generalise well but are computationally intractable in real time."
  - q: "What is the flow depth normalisation layer?"
    a: "A layer proposed in the paper that ameliorates the issue of inferior two-view depth predictions from the optical flow network."
  - q: "How was RTVS evaluated?"
    a: "With extensive experiments on the Habitat simulator, for visual servoing in six degrees of freedom (6DoF). The paper reports a notable decrease in servoing time compared with other approaches that optimise over a time horizon."
bibtex: |
  @inproceedings{qureshi2021rtvs,
    author    = {M. Nomaan Qureshi and Pushkal Katara and Abhinav Gupta and Harit Pandya and Y V S Harish and AadilMehdi Sanchawala and Gourav Kumar and Brojeshwar Bhowmick and K. Madhava Krishna},
    title     = {RTVS: A Lightweight Differentiable MPC Framework for Real-Time Visual Servoing},
    booktitle = {2021 IEEE/RSJ International Conference on Intelligent Robots and Systems (IROS)},
    year      = {2021},
    pages     = {3798-3805},
    doi       = {10.1109/IROS51168.2021.9636290}
  }
---
