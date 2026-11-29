# reach-to-push.github.io

Project page for **Learning Whole-Body Quadrupedal Pushing Across Geometry and Physics Variation**
(Ebasa Temesgen, Dhyan Thakkar, Sarah Boelter, Greta Brown, Maria Gini; University of Minnesota).

Live at <https://reach-to-push.github.io>.

## Citation

```bibtex
@inproceedings{temesgen2026wholebody,
  title     = {Learning Whole-Body Quadrupedal Pushing Across Geometry and Physics Variation},
  author    = {Temesgen, Ebasa and Thakkar, Dhyan and Boelter, Sarah and Brown, Greta and Gini, Maria},
  booktitle = {IEEE ICRA 2026 Workshop: Path Towards Generalizable Contact-Rich Robotics: Control and Representation},
  year      = {2026},
  url       = {https://reach-to-push.github.io}
}
```

## What is on the page

| Section | Source |
| --- | --- |
| Hero loop, film, robot clips | Blender renders of recorded Isaac Lab policy motion (`media/`) |
| 3D replay | Recorded link and object poses, replayed with three.js (`assets/rollouts/`, `assets/js/replay.js`) |
| Results chart | Table III and Fig. 4 of the workshop paper (`assets/js/site.js`, `METRICS`) |
| Unseen chair, live trajectory | Raw Isaac Lab screen captures |
| Paper | `paper.pdf` (workshop version, compressed for the web) |

Plain static site: no build step, no external requests. Fonts (Instrument Serif, Geist, Geist Mono; SIL OFL) and three.js r161 (MIT) are vendored in `assets/`.

## Preview locally

```sh
python3 -m http.server 8000
# open http://localhost:8000
```

## When the arXiv preprint is live

Search `index.html` for `ARXIV:`. There are three spots:

1. the `citation_arxiv_id` meta tag in `<head>` (helps Google Scholar link the versions),
2. the arXiv button in the hero,
3. the arXiv button in the Paper section.

Then update the BibTeX in three places so they stay identical: `cite.bib`, the `<pre id="cite-bib">` block in `index.html`, and `CITATION.cff`. For example:

```bibtex
@article{temesgen2026wholebody,
  title   = {Learning Whole-Body Quadrupedal Pushing Across Geometry and Physics Variation},
  author  = {Temesgen, Ebasa and Thakkar, Dhyan and Boelter, Sarah and Brown, Greta and Gini, Maria},
  journal = {arXiv preprint arXiv:XXXX.XXXXX},
  year    = {2026}
}
```

Replace `paper.pdf` with the arXiv PDF if you want the extended version served here too.
