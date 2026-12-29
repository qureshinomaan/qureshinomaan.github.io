---
layout: "paper-local"
lang: "zh"
paper: "splatsim"
order: 1
permalink: "/zh/papers/splatsim/"
title: "SplatSim：用高斯泼溅实现 RGB 操作策略的零样本仿真到现实迁移"
breaks: "SplatSim：|用高斯泼溅|实现 RGB 操作策略的|零样本|仿真到现实迁移"
description: "SplatSim 用三维高斯泼溅（3DGS）渲染机器人仿真器，在仿真 RGB 图像上训练的操作策略可以零样本迁移到真实机器人（ICRA 2025）。配套工具包自带 UR5、Franka、双臂 YAM、ALOHA 2 和 SO-101，还能把真实机器人的扫描变成 LeRobot 训练数据。"
keywords:
- "SplatSim"
- "高斯泼溅"
- "3DGS"
- "机器人仿真"
- "仿真到现实"
- "Sim2Real"
- "Real2Sim"
- "合成数据"
- "模仿学习"
- "LeRobot"
- "具身智能"
- "Franka"
- "UR5"
- "ALOHA 2"
- "SO-101"
share_image: "/images/splatsim-share.jpg"
last_modified_at: "2026-12-29"
alt: "五个立方体形的房间，每个房间的桌边都有一台机器人：餐厅里的 ALOHA 2、客厅里的 Franka Panda、露台上的双臂 YAM、真实实验室里的 UR5 和厨房里的 SO-101"
use_title: "动手试试"
text: "<code>splatsim</code> 是一个小工具包，在普通电脑上就能运行，不需要 GPU。它可以给机器人摆好姿态并拍照，录下机器人做任务的视频，生成 LeRobot 数据集，也可以把真实机器人的高斯泼溅扫描变成能活动的机器人。"
code: |-
  # 摆好姿态并拍照（角度单位是度）
  splatsim image --robot franka --deg "0 -20 0 -135 0 115 45" --objects apple,plate --out franka.png

  # 生成抓取放置数据，LeRobot 格式
  splatsim data --robot yam --task "put the apple on the plate" --episodes 10 --out my_data

  # 把真实机器人的扫描变成能活动的机器人
  splatsim scan --splat point_cloud.ply --robot ur5 --deg "0 -90 90 -90 -90 0" --out my_ur5
tested: "机器人是真的在抓：接触和摩擦由 MuJoCo 仿真，失败的尝试会被丢弃。用两个 CPU 核心，生成一条数据大约需要半分钟。扫描功能用论文里真实的 UR5 扫描和五种机器人的仿真扫描测试过。目前还没有人用这个工具包的数据训练策略并在真机上验证，论文的结果来自它自己的流程。"
ask: "请阅读 https://qureshinomaan.github.io/zh/splatsim/guide.txt ，安装 SplatSim，生成 10 条双臂 YAM 把苹果放到盘子上的数据（LeRobot 格式），并把预览图给我看。"
film: "其中四个房间取自 Stephane Agullo 的<a href=\"https://superspl.at/view?id=cdcec084\">高斯泼溅公寓</a>（<a href=\"https://creativecommons.org/licenses/by/4.0/\">CC BY 4.0</a>）。"
faq:
- q: "SplatSim 是什么？"
  a: "一个把高斯泼溅作为主要渲染方式的机器人仿真框架。它用高斯泼溅代替传统的网格模型，缩小仿真图像与真实图像之间的差距，适合以 RGB 图像为输入的操作策略。"
- q: "论文里的零样本迁移效果怎么样？"
  a: "在 SplatSim 中训练、不做微调直接部署到真实机器人的策略，平均成功率为 86.25%；用真实数据训练的策略为 97.5%。"
- q: "怎样把我自己机器人的高斯泼溅扫描变成仿真？"
  a: "绕着机器人拍一段视频，训练 3D 高斯泼溅，然后运行一条命令：splatsim scan --splat point_cloud.ply --robot ur5，再用 --deg 给出扫描时的关节角。扫描的比例和朝向不限，工具会自己找到桌面和机器人，并给每个高斯点标上所属的连杆。"
- q: "支持哪些机器人？"
  a: "自带带 Robotiq 夹爪的 UR5、Franka Panda、I2RT 双臂 YAM、ALOHA 2 和 SO-101。其他机械臂可以从 URDF 或 MuJoCo 文件加载，用来摆姿态和拍照；抓取放置任务目前只支持这五种。"
- q: "没有真机，能做出训练数据吗？"
  a: "能。splatsim data 在 MuJoCo 中仿真抓取，只保留成功的，用高斯泼溅渲染每个相机的画面，并保存为 LeRobot v3.0 数据集。"
---
