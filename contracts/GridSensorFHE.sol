// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import { FHE, euint32, ebool } from "@fhevm/solidity/lib/FHE.sol";
import { SepoliaConfig } from "@fhevm/solidity/config/ZamaConfig.sol";

contract GridSensorFHE is SepoliaConfig {
    struct EncryptedSensorData {
        uint256 sensorId;
        euint32 encryptedVoltage;       // Encrypted voltage reading
        euint32 encryptedCurrent;       // Encrypted current reading
        euint32 encryptedFirmwareHash;  // Encrypted firmware hash
        uint256 timestamp;
    }
    
    struct DecryptedSensorData {
        uint32 voltage;
        uint32 current;
        uint32 firmwareHash;
        bool isValid;
    }

    uint256 public sensorCount;
    mapping(uint256 => EncryptedSensorData) public encryptedSensorData;
    mapping(uint256 => DecryptedSensorData) public decryptedSensorData;
    
    mapping(uint256 => euint32) private encryptedSensorStatus;
    uint256[] private sensorList;
    
    mapping(uint256 => uint256) private requestToSensorId;
    
    event DataReceived(uint256 indexed sensorId, uint256 timestamp);
    event VerificationRequested(uint256 indexed sensorId);
    event DataVerified(uint256 indexed sensorId, bool isValid);
    
    modifier onlyGridOperator(uint256 sensorId) {
        // Add authorization logic for grid operators
        _;
    }
    
    function submitEncryptedSensorData(
        euint32 encryptedVoltage,
        euint32 encryptedCurrent,
        euint32 encryptedFirmwareHash
    ) public {
        sensorCount += 1;
        uint256 newId = sensorCount;
        
        encryptedSensorData[newId] = EncryptedSensorData({
            sensorId: newId,
            encryptedVoltage: encryptedVoltage,
            encryptedCurrent: encryptedCurrent,
            encryptedFirmwareHash: encryptedFirmwareHash,
            timestamp: block.timestamp
        });
        
        decryptedSensorData[newId] = DecryptedSensorData({
            voltage: 0,
            current: 0,
            firmwareHash: 0,
            isValid: false
        });
        
        emit DataReceived(newId, block.timestamp);
    }
    
    function requestDataVerification(uint256 sensorId) public onlyGridOperator(sensorId) {
        EncryptedSensorData storage data = encryptedSensorData[sensorId];
        require(!decryptedSensorData[sensorId].isValid, "Already verified");
        
        bytes32[] memory ciphertexts = new bytes32[](3);
        ciphertexts[0] = FHE.toBytes32(data.encryptedVoltage);
        ciphertexts[1] = FHE.toBytes32(data.encryptedCurrent);
        ciphertexts[2] = FHE.toBytes32(data.encryptedFirmwareHash);
        
        uint256 reqId = FHE.requestDecryption(ciphertexts, this.verifySensorData.selector);
        requestToSensorId[reqId] = sensorId;
        
        emit VerificationRequested(sensorId);
    }
    
    function verifySensorData(
        uint256 requestId,
        bytes memory cleartexts,
        bytes memory proof
    ) public {
        uint256 sensorId = requestToSensorId[requestId];
        require(sensorId != 0, "Invalid request");
        
        EncryptedSensorData storage eData = encryptedSensorData[sensorId];
        DecryptedSensorData storage dData = decryptedSensorData[sensorId];
        require(!dData.isValid, "Already verified");
        
        FHE.checkSignatures(requestId, cleartexts, proof);
        
        uint32[] memory results = abi.decode(cleartexts, (uint32[]));
        
        dData.voltage = results[0];
        dData.current = results[1];
        dData.firmwareHash = results[2];
        
        // Validate data ranges and firmware hash
        bool isValid = validateSensorReadings(dData.voltage, dData.current) && 
                      validateFirmwareHash(dData.firmwareHash);
        
        dData.isValid = isValid;
        
        emit DataVerified(sensorId, isValid);
    }
    
    function validateSensorReadings(uint32 voltage, uint32 current) private pure returns (bool) {
        // Validate against expected operational ranges
        return (voltage >= 10000 && voltage <= 50000) && 
               (current >= 100 && current <= 2000);
    }
    
    function validateFirmwareHash(uint32 hash) private pure returns (bool) {
        // Compare with known good firmware hashes
        return hash == 0x1234ABCD || hash == 0x5678EF01;
    }
    
    function getDecryptedSensorData(uint256 sensorId) public view returns (
        uint32 voltage,
        uint32 current,
        uint32 firmwareHash,
        bool isValid
    ) {
        DecryptedSensorData storage d = decryptedSensorData[sensorId];
        return (d.voltage, d.current, d.firmwareHash, d.isValid);
    }
    
    function calculateGridHealth(euint32[] memory voltages, euint32[] memory currents) public pure returns (euint32) {
        require(voltages.length == currents.length, "Array length mismatch");
        
        euint32 totalPower = FHE.asEuint32(0);
        for (uint i = 0; i < voltages.length; i++) {
            euint32 power = FHE.mul(voltages[i], currents[i]);
            totalPower = FHE.add(totalPower, power);
        }
        return FHE.div(totalPower, FHE.asEuint32(uint32(voltages.length)));
    }
    
    function requestSensorStatusDecryption(uint256 sensorId) public onlyGridOperator(sensorId) {
        euint32 status = encryptedSensorStatus[sensorId];
        require(FHE.isInitialized(status), "Sensor not found");
        
        bytes32[] memory ciphertexts = new bytes32[](1);
        ciphertexts[0] = FHE.toBytes32(status);
        
        uint256 reqId = FHE.requestDecryption(ciphertexts, this.decryptSensorStatus.selector);
        requestToSensorId[reqId] = sensorId;
    }
    
    function decryptSensorStatus(
        uint256 requestId,
        bytes memory cleartexts,
        bytes memory proof
    ) public {
        uint256 sensorId = requestToSensorId[requestId];
        
        FHE.checkSignatures(requestId, cleartexts, proof);
        
        uint32 status = abi.decode(cleartexts, (uint32));
        // Handle decrypted status as needed
    }
    
    function bytes32ToUint(bytes32 b) private pure returns (uint256) {
        return uint256(b);
    }
}