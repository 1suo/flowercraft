import { DNA } from './dna.js';
import { Vertex } from './vertex.js';

export class Flower {
  constructor(dna) {
    this.dna = dna;
    this.vertices = [];
    this.geometry = new THREE.BufferGeometry();
    this.material = new THREE.MeshBasicMaterial({ color: 0xffffff, wireframe: true });
    this.mesh = new THREE.Mesh(this.geometry, this.material);
    
    this.initVertices();
  }

  initVertices() {
    // Start with a single cell at origin or a few cells in a pattern
    this.vertices.push(new Vertex(new THREE.Vector3(0, 0, 0), this.getInitialGenes()));
    this.updateGeometry();
  }

  getInitialGenes() {
    // Return genes that are universally expressed or in the first whorl
    return [this.dna.getGene('APETALA1'), this.dna.getGene('APETALA2')];
  }

  updateGeometry() {
    const positions = new Float32Array(this.vertices.length * 3);
    this.vertices.forEach((vertex, i) => {
      positions[i * 3] = vertex.position.x;
      positions[i * 3 + 1] = vertex.position.y;
      positions[i * 3 + 2] = vertex.position.z;
    });
    this.geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  }

  animate() {
    this.vertices.forEach(vertex => {
      vertex.updateGeneExpression();
      // Simulate cell division at certain conditions
      if (Math.random() < 0.01) { // Probability of division, adjust as needed
        const newVertex = vertex.divide();
        this.vertices.push(newVertex);
      }
    });
    this.updateGeometry();
  }
}
